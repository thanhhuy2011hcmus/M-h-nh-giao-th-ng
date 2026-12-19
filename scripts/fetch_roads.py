#!/usr/bin/env python3
"""
Tải và xử lý hình học tham chiếu OpenStreetMap cho 10 tên đường của B6.

- Nguồn: OpenStreetMap qua Overpass API (ODbL). Mỗi tên đường một truy vấn nhỏ,
  chạy tuần tự, có timeout, retry hữu hạn với exponential backoff và cache.
- Không tải toàn bộ mạng đường của thành phố.
- Chỉ dùng thư viện chuẩn của Python 3.10+.

Cách dùng:
    python scripts/fetch_roads.py              # dùng cache nếu có, chỉ gọi mạng khi thiếu cache
    python scripts/fetch_roads.py --refresh    # bỏ qua cache, tải lại từ Overpass
    python scripts/fetch_roads.py --offline    # chỉ dùng cache, không gọi mạng

Đầu ra:
    public/data/roads.geojson              hình học trình diễn (đã gộp đoạn + giản lược nhẹ)
    public/data/road_geometry_report.json  provenance + trạng thái xác minh từng tuyến
    data_cache/osm/<road_id>.json          phản hồi Overpass gốc (cache)
    data_cache/osm/roads_raw.geojson       hình học gốc của các way được chấp nhận (chưa giản lược)
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import math
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data_cache" / "osm"
OUT_DIR = ROOT / "public" / "data"
STATS_FILE = OUT_DIR / "traffic_statistics.json"

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
USER_AGENT = "saigon-traffic-atlas/1.0 (student data-visualisation project; low-volume, cached)"

# Vùng tìm ứng viên (south, west, north, east) — phạm vi khảo sát 2020–2021 theo đề bài.
# Chỉ dùng để tìm ứng viên, KHÔNG phải ranh giới hành chính.
SURVEY_BBOX = (10.70, 106.55, 10.90, 106.80)

# Loại đường được chấp nhận. Loại *_link (đường dẫn/nhánh rẽ), footway, path… bị loại.
MAIN_HIGHWAYS = {
    "motorway", "trunk", "primary", "secondary", "tertiary",
    "unclassified", "residential", "living_street",
}
ALLEY_HIGHWAYS = MAIN_HIGHWAYS | {"service"}

# Tolerance (mét) cho việc gộp hai way có đầu mút trùng nhau.
MERGE_TOLERANCE_M = 1.0
# Khoảng cách (mét) để coi các thành phần rời là cùng một cụm (chỉ dùng để chọn cụm, KHÔNG nối hình học).
CLUSTER_GAP_M = 400.0
# Tolerance Douglas–Peucker (mét) cho hình học trình diễn.
SIMPLIFY_TOLERANCE_M = 2.0

ROADS: dict[str, dict] = {
    "truong-dinh": {
        "overpass_regex": "Trương Định",
        "accept_names": ["Trương Định"],
        "highways": MAIN_HIGHWAYS,
    },
    "nguyen-thi-minh-khai": {
        "overpass_regex": "Nguyễn Thị Minh Khai",
        "accept_names": ["Nguyễn Thị Minh Khai"],
        "highways": MAIN_HIGHWAYS,
    },
    "ly-thuong-kiet": {
        "overpass_regex": "^(Đường )?Lý Thường Kiệt$",
        "accept_names": ["Lý Thường Kiệt"],
        "highways": MAIN_HIGHWAYS,
    },
    "nguyen-dinh-chieu": {
        "overpass_regex": "Nguyễn Đình Chiểu",
        "accept_names": ["Nguyễn Đình Chiểu"],
        "highways": MAIN_HIGHWAYS,
    },
    "hem-373-ly-thuong-kiet": {
        # Tìm rộng mọi tên có "373" để kiểm tra; chỉ chấp nhận tên đúng hẻm 373 Lý Thường Kiệt.
        "overpass_regex": "373",
        "accept_names": [
            "Hẻm 373 Lý Thường Kiệt", "Hẻm 373 Đường Lý Thường Kiệt",
            "Hẻm số 373 Lý Thường Kiệt", "373 Lý Thường Kiệt",
        ],
        "highways": ALLEY_HIGHWAYS,
    },
    "nguyen-kiem": {
        "overpass_regex": "Nguyễn Kiệm",
        "accept_names": ["Nguyễn Kiệm"],
        "highways": MAIN_HIGHWAYS,
    },
    "vo-van-kiet": {
        "overpass_regex": "Võ Văn Kiệt",
        "accept_names": ["Võ Văn Kiệt", "Đại lộ Võ Văn Kiệt"],
        "highways": MAIN_HIGHWAYS,
    },
    "3-thang-2": {
        "overpass_regex": "(3|Ba) ?(Tháng|tháng) ?(2|Hai|hai)|3/2",
        "accept_names": ["3 Tháng 2", "Ba Tháng Hai", "3/2", "Ba Tháng 2"],
        "highways": MAIN_HIGHWAYS,
    },
    "quoc-lo-1": {
        "overpass_regex": "Quốc (lộ|Lộ) ?1A?$|^QL ?1A?$",
        "ref_regex": "^(QL|QL\\.)? ?1A?$",
        "accept_names": ["Quốc lộ 1", "Quốc lộ 1A", "QL1", "QL1A", "QL 1", "QL 1A", "QL.1A", "QL.1"],
        "highways": MAIN_HIGHWAYS,
        "match_ref": True,
        # Xa lộ Hà Nội mang ref=QL.1 trong OSM hiện tại nhưng đã có tên riêng trong giai đoạn 2020–2021,
        # nên bản ghi của nó sẽ được gộp dưới tên "Xa lộ Hà Nội", không phải "Quốc Lộ 1".
        "exclude_names": ["Xa lộ Hà Nội"],
    },
    "to-hien-thanh": {
        "overpass_regex": "Tô Hiến Thành",
        "accept_names": ["Tô Hiến Thành"],
        "highways": MAIN_HIGHWAYS,
    },
}

# Kết luận kiểm định GIS thủ công (Vòng 1). Ghi đè trạng thái tự động khi có lý do.
# Mỗi mục phải có lý do; xem docs/GEOMETRY_VALIDATION.md.
AUDIT_OVERRIDES: dict[str, dict] = {}
AUDIT_FILE = Path(__file__).resolve().parent / "gis_audit.json"

NAME_TAGS = ("name", "name:vi", "alt_name", "official_name")

log = logging.getLogger("fetch_roads")


# ----------------------------------------------------------------------------- utils

def norm(s: str) -> str:
    """Chuẩn hoá phục vụ so khớp: NFC, chữ thường, gộp khoảng trắng, bỏ tiền tố 'đường'."""
    s = unicodedata.normalize("NFC", s).strip().lower()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"^(đường|duong|đ\.)\s+", "", s)
    return s


def vincenty_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    """Khoảng cách geodesic trên ellipsoid WGS84 (Vincenty inverse)."""
    if lon1 == lon2 and lat1 == lat2:
        return 0.0
    a, f = 6378137.0, 1 / 298.257223563
    b = (1 - f) * a
    L = math.radians(lon2 - lon1)
    U1 = math.atan((1 - f) * math.tan(math.radians(lat1)))
    U2 = math.atan((1 - f) * math.tan(math.radians(lat2)))
    sinU1, cosU1, sinU2, cosU2 = math.sin(U1), math.cos(U1), math.sin(U2), math.cos(U2)
    lam = L
    for _ in range(200):
        sinLam, cosLam = math.sin(lam), math.cos(lam)
        sinSig = math.hypot(cosU2 * sinLam, cosU1 * sinU2 - sinU1 * cosU2 * cosLam)
        if sinSig == 0:
            return 0.0
        cosSig = sinU1 * sinU2 + cosU1 * cosU2 * cosLam
        sig = math.atan2(sinSig, cosSig)
        sinAlpha = cosU1 * cosU2 * sinLam / sinSig
        cos2Alpha = 1 - sinAlpha ** 2
        cos2SigM = cosSig - 2 * sinU1 * sinU2 / cos2Alpha if cos2Alpha else 0.0
        C = f / 16 * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha))
        lamPrev = lam
        lam = L + (1 - C) * f * sinAlpha * (sig + C * sinSig * (cos2SigM + C * cosSig * (-1 + 2 * cos2SigM ** 2)))
        if abs(lam - lamPrev) < 1e-12:
            break
    u2 = cos2Alpha * (a ** 2 - b ** 2) / b ** 2
    A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
    B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
    dSig = B * sinSig * (cos2SigM + B / 4 * (cosSig * (-1 + 2 * cos2SigM ** 2)
                                            - B / 6 * cos2SigM * (-3 + 4 * sinSig ** 2) * (-3 + 4 * cos2SigM ** 2)))
    return b * A * (sig - dSig)


def line_length_m(coords: list[list[float]]) -> float:
    return sum(vincenty_m(*coords[i], *coords[i + 1]) for i in range(len(coords) - 1))


class LocalProj:
    """Phép chiếu phương vị cục bộ (equirectangular quanh gốc) — chỉ dùng cho giản lược/khoảng cách gần."""

    def __init__(self, lon0: float, lat0: float):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = 111320.0 * math.cos(math.radians(lat0))
        self.ky = 110574.0

    def fwd(self, lon: float, lat: float) -> tuple[float, float]:
        return (lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky


def douglas_peucker(pts: list[tuple[float, float]], tol: float) -> list[int]:
    """Trả về chỉ số các điểm giữ lại (luôn giữ hai đầu)."""
    n = len(pts)
    if n < 3:
        return list(range(n))
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for k in range(i + 1, j):
            x, y = pts[k]
            if L2 == 0:
                d = math.hypot(x - x1, y - y1)
            else:
                t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / L2))
                d = math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
            if d > best:
                best, bi = d, k
        if best > tol:
            keep[bi] = True
            stack.append((i, bi))
            stack.append((bi, j))
    return [k for k in range(n) if keep[k]]


# ----------------------------------------------------------------------------- overpass

def build_query(cfg: dict) -> str:
    s, w, n, e = SURVEY_BBOX
    bbox = f"({s},{w},{n},{e})"
    rx = cfg["overpass_regex"].replace('"', '\\"')
    parts = [f'way["highway"]["{tag}"~"{rx}"]{bbox};' for tag in NAME_TAGS]
    if cfg.get("ref_regex"):
        parts.append(f'way["highway"]["ref"~"{cfg["ref_regex"]}"]{bbox};')
    return "[out:json][timeout:90];\n(\n  " + "\n  ".join(parts) + "\n);\nout tags geom;"


def overpass_fetch(query: str, retries: int = 4) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode()
    last_err: Exception | None = None
    for attempt in range(retries):
        endpoint = OVERPASS_ENDPOINTS[min(attempt // 2, len(OVERPASS_ENDPOINTS) - 1)]
        req = urllib.request.Request(endpoint, data=data, headers={"User-Agent": USER_AGENT})
        try:
            log.info("  → %s (lần %d)", endpoint, attempt + 1)
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
            wait = 5 * (2 ** attempt)
            log.warning("  lỗi: %s — chờ %ds rồi thử lại", exc, wait)
            time.sleep(wait)
    raise RuntimeError(f"Overpass thất bại sau {retries} lần: {last_err}")


def get_response(road_id: str, cfg: dict, mode: str) -> tuple[dict, str, str]:
    """Trả về (phản hồi, retrieved_at, query). Cache lưu cả query và thời điểm tải."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = CACHE_DIR / f"{road_id}.json"
    query = build_query(cfg)
    if mode != "refresh" and cache_file.exists():
        cached = json.loads(cache_file.read_text(encoding="utf-8"))
        if cached.get("query") == query or mode == "offline":
            log.info("  dùng cache %s", cache_file.name)
            return cached["response"], cached["retrieved_at"], cached["query"]
    if mode == "offline":
        raise FileNotFoundError(f"Không có cache cho {road_id} (chế độ --offline)")
    resp = overpass_fetch(query)
    retrieved_at = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    cache_file.write_text(json.dumps(
        {"road_id": road_id, "retrieved_at": retrieved_at, "query": query, "response": resp},
        ensure_ascii=False), encoding="utf-8")
    time.sleep(3)  # lịch sự với máy chủ Overpass
    return resp, retrieved_at, query


# ----------------------------------------------------------------------------- geometry

def merge_lines(lines: list[list[list[float]]], tol_m: float) -> list[list[list[float]]]:
    """Gộp các polyline có đầu mút trùng nhau (≤ tol_m). Không bao giờ nối hai đầu rời bằng đoạn thẳng giả.
    Chỉ gộp tại nút có đúng hai đầu mút gặp nhau để giữ nguyên các nút giao (degree > 2)."""
    lines = [l[:] for l in lines if len(l) >= 2]

    def key(p):  # lưới ~1 m để tìm đầu mút trùng
        return (round(p[0] * 1e5), round(p[1] * 1e5))

    changed = True
    while changed:
        changed = False
        ends: dict[tuple, list[tuple[int, int]]] = {}
        for i, l in enumerate(lines):
            ends.setdefault(key(l[0]), []).append((i, 0))
            ends.setdefault(key(l[-1]), []).append((i, -1))
        for k, lst in ends.items():
            if len(lst) != 2:
                continue
            (i, ei), (j, ej) = lst
            if i == j:
                continue
            a, b = lines[i], lines[j]
            if vincenty_m(*(a[0] if ei == 0 else a[-1]), *(b[0] if ej == 0 else b[-1])) > tol_m:
                continue
            if ei == 0:
                a = a[::-1]
            if ej == -1:
                b = b[::-1]
            merged = a + b[1:]
            lines = [l for idx, l in enumerate(lines) if idx not in (i, j)] + [merged]
            changed = True
            break
    return lines


def min_dist_between(l1: list, l2: list, proj: LocalProj) -> float:
    p1 = [proj.fwd(*p) for p in l1]
    p2 = [proj.fwd(*p) for p in l2]
    best = float("inf")
    for (x, y) in p1:
        for (u, v) in p2:
            d = (x - u) ** 2 + (y - v) ** 2
            if d < best:
                best = d
    return math.sqrt(best)


def cluster_lines(lines: list, proj: LocalProj, gap_m: float) -> list[list[int]]:
    n = len(lines)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(n):
        for j in range(i + 1, n):
            if find(i) != find(j) and min_dist_between(lines[i], lines[j], proj) <= gap_m:
                parent[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def focus_point(lines: list, proj: LocalProj) -> list[float]:
    """Điểm focus nằm trên tuyến: trọng tâm theo chiều dài, rồi chiếu lên điểm gần nhất của hình học.
    Tránh trường hợp centroid rơi xa tuyến (đường cong, nhiều thành phần)."""
    sx = sy = sl = 0.0
    for l in lines:
        for i in range(len(l) - 1):
            seg = vincenty_m(*l[i], *l[i + 1])
            sx += seg * (l[i][0] + l[i + 1][0]) / 2
            sy += seg * (l[i][1] + l[i + 1][1]) / 2
            sl += seg
    cx, cy = sx / sl, sy / sl
    tx, ty = proj.fwd(cx, cy)
    best, bp = float("inf"), None
    for l in lines:
        for i in range(len(l) - 1):
            (x1, y1), (x2, y2) = proj.fwd(*l[i]), proj.fwd(*l[i + 1])
            dx, dy = x2 - x1, y2 - y1
            L2 = dx * dx + dy * dy
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((tx - x1) * dx + (ty - y1) * dy) / L2))
            px, py = x1 + t * dx, y1 + t * dy
            d = math.hypot(px - tx, py - ty)
            if d < best:
                best = d
                bp = [l[i][0] + t * (l[i + 1][0] - l[i][0]), l[i][1] + t * (l[i + 1][1] - l[i][1])]
    return [round(bp[0], 7), round(bp[1], 7)]


def valid_coords(coords: list) -> bool:
    if len(coords) < 2:
        return False
    for lon, lat in coords:
        if not (math.isfinite(lon) and math.isfinite(lat) and -180 <= lon <= 180 and -90 <= lat <= 90):
            return False
    return len({(round(lon, 7), round(lat, 7)) for lon, lat in coords}) >= 2


# ----------------------------------------------------------------------------- main processing

def process_road(road_id: str, cfg: dict, stat: dict, mode: str) -> tuple[dict | None, dict, list]:
    log.info("[%s] %s", stat["rank"], stat["road_name"])
    resp, retrieved_at, query = get_response(road_id, cfg, mode)
    accept = {norm(n) for n in cfg["accept_names"]}
    ways = [e for e in resp.get("elements", []) if e.get("type") == "way" and e.get("geometry")]

    accepted, rejected = [], []
    for w in ways:
        tags = w.get("tags", {})
        names = {t: tags[t] for t in NAME_TAGS if t in tags}
        matched = [v for v in names.values() if norm(v) in accept]
        if not matched and cfg.get("match_ref") and "ref" in tags:
            refs = [r.strip() for r in tags["ref"].split(";")]
            matched = [f"ref={r}" for r in refs if norm(r) in accept]
        reason = None
        excl = {norm(n) for n in cfg.get("exclude_names", [])}
        if any(norm(v) in excl for v in names.values()):
            reason = f"tên bị loại có chủ đích (xem exclude_names): {names}"
        elif not matched:
            reason = f"tên không khớp chính xác: {names or tags.get('ref')}"
        elif tags.get("highway") not in cfg["highways"]:
            reason = f"loại highway={tags.get('highway')} không phù hợp (link/footway/service…)"
        coords = [[round(p["lon"], 7), round(p["lat"], 7)] for p in w["geometry"]]
        if reason is None and not valid_coords(coords):
            reason = "hình học không hợp lệ"
        rec = {"osm_way_id": w["id"], "highway": tags.get("highway"), "names": names,
               "ref": tags.get("ref"), "matched": matched}
        if reason:
            rec["reason"] = reason
            rejected.append(rec)
        else:
            rec["coords"] = coords
            accepted.append(rec)

    report = {
        "road_id": road_id,
        "road_name_b6": stat["road_name"],
        "source": "OpenStreetMap contributors (ODbL) qua Overpass API",
        "source_url": "https://www.openstreetmap.org/",
        "overpass_query": query,
        "retrieved_at": retrieved_at,
        "search_bbox_swne": list(SURVEY_BBOX),
        "candidate_way_count": len(ways),
        "rejected_ways": [{k: v for k, v in r.items() if k != "coords"} for r in rejected],
    }

    if not accepted:
        report.update({
            "verification_status": "unavailable",
            "verification_notes": "Không tìm thấy way OSM nào có tên khớp chính xác trong vùng tìm kiếm. "
                                  "Không vẽ hình học thay thế.",
            "osm_way_ids": [], "matched_names": [], "geometry_scope": None,
            "bounds": None, "focus_point": None,
        })
        log.info("  → unavailable (%d ứng viên, 0 chấp nhận)", len(ways))
        return None, report, []

    lons = [c[0] for r in accepted for c in r["coords"]]
    lats = [c[1] for r in accepted for c in r["coords"]]
    proj = LocalProj(sum(lons) / len(lons), sum(lats) / len(lats))

    merged = merge_lines([r["coords"] for r in accepted], MERGE_TOLERANCE_M)
    clusters = cluster_lines(merged, proj, CLUSTER_GAP_M)
    cl_info = []
    for idx in clusters:
        L = sum(line_length_m(merged[i]) for i in idx)
        cl_info.append((L, idx))
    cl_info.sort(key=lambda t: -t[0])
    main_len, main_idx = cl_info[0]
    other = cl_info[1:]

    # Cụm phụ: giữ lại nếu đủ lớn (≥ 25% cụm chính) — có thể là đoạn hợp lệ bị đứt trong OSM;
    # loại nếu nhỏ và xa — nhiều khả năng là đường trùng tên ở khu khác.
    kept_clusters = [main_idx]
    dropped_clusters = []
    for L, idx in other:
        d = min(min_dist_between(merged[i], merged[j], proj) for i in idx for j in main_idx)
        info = {"length_m": round(L), "distance_to_main_m": round(d),
                "sample_point": merged[idx[0]][len(merged[idx[0]]) // 2]}
        if L >= 0.25 * main_len:
            kept_clusters.append(idx)
            info["decision"] = "giữ — cụm lớn (≥25% cụm chính), cần kiểm định thủ công"
        else:
            info["decision"] = "loại — cụm nhỏ tách rời, nghi đường trùng tên ở khu vực khác"
            dropped_clusters.append(info)
            continue
        dropped_clusters.append(info)

    final_lines = [merged[i] for idx in kept_clusters for i in idx]
    kept_pts = {(c[0], c[1]) for l in final_lines for c in l}
    kept_ways = [r for r in accepted if (r["coords"][0][0], r["coords"][0][1]) in kept_pts]
    dropped_ways = [r for r in accepted if r not in kept_ways]
    for r in dropped_ways:
        report["rejected_ways"].append({**{k: v for k, v in r.items() if k != "coords"},
                                        "reason": "thuộc cụm nhỏ tách rời (xem cluster_decisions)"})

    # Giản lược trình diễn (giữ hai đầu mỗi polyline; không làm cong/đổi tuyến).
    simplified = []
    for l in final_lines:
        pts = [proj.fwd(*p) for p in l]
        keep = douglas_peucker(pts, SIMPLIFY_TOLERANCE_M)
        simplified.append([l[k] for k in keep])

    raw_len = sum(line_length_m(l) for l in final_lines)
    all_lon = [c[0] for l in final_lines for c in l]
    all_lat = [c[1] for l in final_lines for c in l]
    bounds = [min(all_lon), min(all_lat), max(all_lon), max(all_lat)]
    fp = focus_point(final_lines, proj)
    matched_names = sorted({m for r in kept_ways for m in r["matched"]})
    ambiguous = len(kept_clusters) > 1

    status = "ambiguous_reference" if ambiguous else "verified_reference"
    notes = [f"{len(kept_ways)} way OSM có tên khớp chính xác ({', '.join(matched_names)}).",
             f"Gộp thành {len(final_lines)} polyline (tolerance đầu mút {MERGE_TOLERANCE_M} m; không nối đoạn rời)."]
    if ambiguous:
        notes.append("Có nhiều cụm hình học lớn tách rời — phạm vi tuyến chưa chắc chắn.")
    if dropped_ways:
        notes.append(f"Loại {len(dropped_ways)} way thuộc cụm nhỏ tách rời (nghi trùng tên).")

    override = AUDIT_OVERRIDES.get(road_id)
    if override:
        status = override["verification_status"]
        notes.append("Kiểm định thủ công: " + override["note"])

    report.update({
        "verification_status": status,
        "verification_notes": " ".join(notes),
        "osm_way_ids": sorted(r["osm_way_id"] for r in kept_ways),
        "matched_names": matched_names,
        "geometry_scope": override.get("geometry_scope") if override else
        "Toàn bộ các way OSM cùng tên trong vùng tìm kiếm (hình học tham chiếu hiện tại, "
        "không phải phạm vi đoạn được khảo sát 2020–2021).",
        "bounds": [round(v, 7) for v in bounds],
        "focus_point": fp,
        "reference_length_m": round(raw_len),
        "reference_length_method": "Geodesic WGS84 (Vincenty) trên hình học gốc chưa giản lược.",
        "component_count": len(final_lines),
        "cluster_decisions": dropped_clusters,
        "vertex_count_raw": sum(len(l) for l in final_lines),
        "vertex_count_display": sum(len(l) for l in simplified),
        "simplify_tolerance_m": SIMPLIFY_TOLERANCE_M,
        "merge_tolerance_m": MERGE_TOLERANCE_M,
        "cluster_gap_m": CLUSTER_GAP_M,
    })
    feature = {
        "type": "Feature",
        "id": road_id,
        "properties": {"road_id": road_id, "verification_status": status,
                       "focus_point": fp, "bounds": report["bounds"]},
        "geometry": {"type": "MultiLineString", "coordinates": simplified},
    }
    raw_features = [{"type": "Feature",
                     "properties": {"road_id": road_id, "osm_way_id": r["osm_way_id"],
                                    "highway": r["highway"], "names": r["names"]},
                     "geometry": {"type": "LineString", "coordinates": r["coords"]}} for r in kept_ways]
    log.info("  → %s: %d way, %d polyline, %.1f km", status, len(kept_ways), len(final_lines), raw_len / 1000)
    return feature, report, raw_features


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--refresh", action="store_true", help="bỏ qua cache, tải lại")
    g.add_argument("--offline", action="store_true", help="chỉ dùng cache")
    ap.add_argument("--only", help="chỉ xử lý một road_id (debug)")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    mode = "refresh" if args.refresh else "offline" if args.offline else "cache"

    if AUDIT_FILE.exists():
        AUDIT_OVERRIDES.update(json.loads(AUDIT_FILE.read_text(encoding="utf-8")).get("overrides", {}))

    stats = {r["id"]: r for r in json.loads(STATS_FILE.read_text(encoding="utf-8"))["roads"]}
    missing = set(stats) ^ set(ROADS)
    if missing:
        log.error("Cấu hình ROADS không khớp traffic_statistics.json: %s", missing)
        return 2

    features, reports, raw = [], [], []
    for road_id in sorted(stats, key=lambda k: stats[k]["rank"]):
        if args.only and road_id != args.only:
            continue
        try:
            f, rep, rw = process_road(road_id, ROADS[road_id], stats[road_id], mode)
        except Exception as exc:  # một tuyến lỗi không dừng cả dự án
            log.error("  lỗi xử lý %s: %s", road_id, exc)
            rep = {"road_id": road_id, "road_name_b6": stats[road_id]["road_name"],
                   "verification_status": "unavailable",
                   "verification_notes": f"Lỗi khi tải/xử lý: {exc}",
                   "osm_way_ids": [], "matched_names": [], "geometry_scope": None,
                   "bounds": None, "focus_point": None}
            f, rw = None, []
        reports.append(rep)
        if f:
            features.append(f)
        raw.extend(rw)

    if args.only:
        print(json.dumps(reports, ensure_ascii=False, indent=2)[:6000])
        return 0

    generated = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "roads.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "metadata": {
            "attribution": "© OpenStreetMap contributors, ODbL — https://www.openstreetmap.org/copyright",
            "generated_at": generated,
            "crs": "EPSG:4326 (WGS84), thứ tự [longitude, latitude]",
            "note": "Hình học tham chiếu hiện tại từ OSM, đã gộp đoạn và giản lược nhẹ để trình diễn. "
                    "Không phải phạm vi đo của dữ liệu 2020–2021.",
        },
        "features": features,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "road_geometry_report.json").write_text(json.dumps({
        "generated_at": generated,
        "summary": {s: sum(1 for r in reports if r["verification_status"] == s)
                    for s in ("verified_reference", "ambiguous_reference", "unavailable")},
        "status_definitions": {
            "verified_reference": "Đã kiểm tra được tuyến tham chiếu trên OSM (tên, vị trí, tính liên tục). "
                                  "KHÔNG có nghĩa đã đối chiếu với segment gốc của bộ dữ liệu.",
            "ambiguous_reference": "Có ứng viên nhưng phạm vi hoặc tên chưa chắc chắn.",
            "unavailable": "Chưa có hình học đáng tin cậy; không vẽ trên bản đồ.",
        },
        "roads": reports,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    (CACHE_DIR / "roads_raw.geojson").write_text(json.dumps(
        {"type": "FeatureCollection", "features": raw}, ensure_ascii=False), encoding="utf-8")
    log.info("Đã ghi %d feature, báo cáo %d tuyến.", len(features), len(reports))
    return 0


if __name__ == "__main__":
    sys.exit(main())
