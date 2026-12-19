#!/usr/bin/env python3
"""
Tiền xử lý lớp "Road Explorer": các tuyến có bản ghi vận tốc trong dữ liệu khảo sát (ngoài top 10).

Đầu vào (chỉ đọc, không sửa/di chuyển):
    segments.csv        _id, s_node_id, e_node_id, length, street_id, street_name, ...   (đoạn đường)
    segment_status.csv  _id, updated_at, segment_id, velocity                          (bản ghi vận tốc)

Đầu ra công khai (dùng cho website tĩnh; chỉ số liệu tổng hợp):
    public/data/explorer_roads.geojson      hình học + road_id + tên hiển thị
    public/data/explorer_statistics.json    road_id, road_name, mean_velocity_kmh
Đầu ra kiểm định:
    docs/EXPLORER_DATA_REPORT.md            phương pháp + số liệu tổng hợp (công khai được)
    docs/explorer_cleaning_config.json      cấu hình làm sạch đã dùng
    data_cache/explorer/*                   log chi tiết theo đường/đoạn (LOCAL, đã .gitignore)

Hình học: segments.csv tham chiếu ID node/way OpenStreetMap (s_node_id, e_node_id, street_id) nhưng không có toạ độ.
Toạ độ được lấy từ OSM tại đúng thời điểm tạo bảng segments (truy vấn attic Overpass, ngày 2020-10-18) theo lô
nhỏ, có cache, timeout và retry hữu hạn. Mỗi đoạn được kiểm tra chiều dài hình học so với cột `length`.

Cách dùng:
    python scripts/build_explorer.py                       # tìm segments.csv / segment_status.csv ở data_raw/ hoặc gốc dự án
    python scripts/build_explorer.py --segments PATH --status PATH
    python scripts/build_explorer.py --offline             # chỉ dùng cache OSM, không gọi mạng
Chỉ dùng thư viện chuẩn Python ≥ 3.10.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import math
import re
import statistics
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data_cache" / "explorer"
OSM_CACHE = CACHE / "osm_attic"

CONFIG = {
    "velocity_unit": "km/h (giả định của nguồn: cùng đơn vị với ngưỡng ùn tắc < 5 km/h của đồ án; cột max_velocity "
                     "của segments có giá trị 20–80 phù hợp km/h). Không quy đổi.",
    "drop_non_finite_or_unparseable": True,
    "drop_negative": True,
    "drop_orphan_segment_id": True,
    "duplicate_definition": "Trùng hoàn toàn khoá (segment_id, updated_at) — cùng đoạn, cùng thời điểm. Giữ bản đầu.",
    "upper_domain_kmh": 120,
    "upper_domain_reason": "Loại v > 120 km/h: vượt tốc độ tối đa hợp pháp cao nhất tại Việt Nam (120 km/h, chỉ trên "
                           "cao tốc); trong dữ liệu các giá trị này nằm chủ yếu trên đường tertiary/primary đô thị "
                           "→ coi là vi phạm miền giá trị (lỗi đo/ghi). Không dùng max_velocity để loại.",
    "keep_zero_and_one": "Giữ v = 0 và v = 1 km/h (có thể là ùn tắc thật; không có quy tắc chính thức của nhóm xác "
                         "nhận là lỗi). Chỉ gắn cờ và phân tích độ nhạy.",
    "outlier_flag": "Cờ nghi vấn (KHÔNG loại): theo từng tuyến có ≥ 20 quan sát, |0.6745·(v − median)/MAD| > 3.5; "
                    "nếu MAD = 0 dùng ngoài [Q1 − 3·IQR, Q3 + 3·IQR]; nếu IQR cũng = 0 thì không gắn cờ.",
    "outlier_min_n": 20,
    "mad_z": 3.5,
    "iqr_k": 3.0,
    "name_normalisation": "NFC; thay 'Ð/ð' (U+00D0/U+00F0, chữ Eth) bằng 'Đ/đ' (U+0110/U+0111) — nguồn có tên "
                          "'Nguyễn Ðình Chiểu'; gộp khoảng trắng; không phân biệt hoa/thường; bỏ tiền tố 'Đường ' khi so khớp. "
                          "Không gộp hẻm với đường chính; không gộp 'Quốc lộ 1A' với 'Quốc lộ 1'.",
    "same_name_split": "Các đoạn cùng tên được nối theo node chung (s_node_id/e_node_id) và street_id; các cụm "
                       "cách nhau > 300 m được tách thành tuyến riêng (đường trùng tên ở khu khác).",
    "cluster_merge_m": 300,
    "mean_definition": "mean_velocity = Σ v_i / n_valid trên mọi bản ghi hợp lệ của các đoạn thuộc tuyến (trọng số bằng "
                       "nhau theo bản ghi; không lấy trung bình các mean của đoạn).",
    "osm_attic_date": "2020-10-18T13:30:00Z",
    "geometry_length_tolerance": "chấp nhận nếu |L_hình_học − length| ≤ max(5 m, 20% length)",
    "simplify_tolerance_m": 1.0,
    "top10_excluded_names": ["Trương Định", "Nguyễn Thị Minh Khai", "Lý Thường Kiệt", "Nguyễn Đình Chiểu",
                             "Hẻm 373 Lý Thường Kiệt", "Nguyễn Kiệm", "Võ Văn Kiệt", "3 Tháng 2", "Quốc Lộ 1",
                             "Tô Hiến Thành"],
}

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
UA = "saigon-traffic-atlas/1.0 (student data-visualisation project; low-volume, cached)"


# ----------------------------------------------------------------------------- helpers

def fix_name(s: str) -> str:
    s = unicodedata.normalize("NFC", s or "").replace("Ð", "Đ").replace("ð", "đ")
    return re.sub(r"\s+", " ", s).strip()


def name_key(s: str) -> str:
    k = fix_name(s).lower()
    return re.sub(r"^(đường|duong)\s+", "", k)


def slug(s: str) -> str:
    s = unicodedata.normalize("NFD", fix_name(s).lower()).replace("đ", "d")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "road"


def haversine(lon1, lat1, lon2, lat2):
    R = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def plen(coords):
    return sum(haversine(*coords[i], *coords[i + 1]) for i in range(len(coords) - 1))


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_velocity(v: str):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def douglas_peucker(coords, tol_m):
    if len(coords) < 3:
        return coords
    lat0 = coords[0][1]
    kx, ky = 111320.0 * math.cos(math.radians(lat0)), 110574.0
    pts = [((c[0] - coords[0][0]) * kx, (c[1] - lat0) * ky) for c in coords]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        i, j = st.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        best, bi = -1, -1
        for k in range(i + 1, j):
            x, y = pts[k]
            t = 0 if L2 == 0 else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L2))
            d = math.hypot(x - x1 - t * dx, y - y1 - t * dy)
            if d > best:
                best, bi = d, k
        if best > tol_m:
            keep[bi] = True
            st += [(i, bi), (bi, j)]
    return [c for c, k in zip(coords, keep) if k]


# ----------------------------------------------------------------------------- OSM attic

def overpass(query: str, retries: int = 7) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode()
    err = None
    for i in range(retries):
        # Truy vấn attic ([date:...]) chỉ chạy ổn định trên máy chủ chính; máy chủ dự phòng có thể trả rỗng.
        ep = OVERPASS[0] if "[date:" in query else OVERPASS[min(i // 3, len(OVERPASS) - 1)]
        try:
            req = urllib.request.Request(ep, data=data, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=240) as r:
                return json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            err = e
            wait = min(120, 6 * (2 ** i))
            print(f"    Overpass lỗi ({e}); chờ {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"Overpass thất bại: {err}")


def fetch_cached(kind: str, ids: list[int], date: str, offline: bool, batch: int) -> list[dict]:
    """kind ∈ {'way','node'}; cache theo lô (tên file = hash danh sách id)."""
    OSM_CACHE.mkdir(parents=True, exist_ok=True)
    out = []
    ids = sorted(set(ids))
    for b in range(0, len(ids), batch):
        chunk = ids[b:b + batch]
        key = hashlib.sha1((kind + date + ",".join(map(str, chunk))).encode()).hexdigest()[:16]
        f = OSM_CACHE / f"{kind}_{key}.json"
        if f.exists():
            out += json.loads(f.read_text(encoding="utf-8"))["elements"]
            continue
        if offline:
            print(f"    thiếu cache {f.name} (--offline) — bỏ qua {len(chunk)} {kind}", flush=True)
            continue
        print(f"  Overpass attic {kind} {b + 1}–{b + len(chunk)} / {len(ids)}", flush=True)
        body = "out body geom;" if kind == "way" else "out skel;"
        q = f'[out:json][timeout:200][date:"{date}"];{kind}(id:{",".join(map(str, chunk))});{body}'
        resp = overpass(q)
        f.write_text(json.dumps({"date": date, "kind": kind, "ids": chunk,
                                 "retrieved_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
                                 "elements": resp.get("elements", [])}, ensure_ascii=False), encoding="utf-8")
        out += resp.get("elements", [])
        time.sleep(2)
    return out


# ----------------------------------------------------------------------------- pipeline

def find_input(cli: str | None, name: str) -> Path:
    if cli:
        return Path(cli)
    for p in (ROOT / "data_raw" / name, ROOT / name):
        if p.exists():
            return p
    raise FileNotFoundError(f"Không tìm thấy {name} (đặt vào data_raw/ hoặc dùng --{name.split('.')[0].replace('_', '-')})")


def load_segments(path: Path) -> dict[str, dict]:
    segs = {}
    with open(path, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            segs[r["_id"]] = {
                "s": r["s_node_id"], "e": r["e_node_id"], "street_id": r["street_id"],
                "length": float(r["length"]) if r["length"] else None,
                "name": fix_name(r["street_name"]), "type": r.get("street_type", ""),
            }
    return segs


def clean_status(path: Path, segs: dict, log: dict):
    """Đọc từng dòng (streaming) và áp quy tắc làm sạch. Trả về dict segment_id → list velocity hợp lệ."""
    by_seg: dict[str, list[float]] = defaultdict(list)
    seen_keys: set[tuple[str, str]] = set()
    seen_ids: set[str] = set()
    c = Counter()
    with open(path, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            c["rows_read"] += 1
            if r["_id"] in seen_ids:
                c["drop_duplicate_status_id"] += 1
                continue
            seen_ids.add(r["_id"])
            v = parse_velocity(r["velocity"])
            if v is None:
                c["drop_non_finite_or_unparseable"] += 1
                continue
            if v < 0:
                c["drop_negative"] += 1
                continue
            sid = r["segment_id"]
            if sid not in segs:
                c["drop_orphan_segment_id"] += 1
                continue
            key = (sid, r["updated_at"])
            if key in seen_keys:
                c["drop_duplicate_segment_timestamp"] += 1
                continue
            seen_keys.add(key)
            if v > CONFIG["upper_domain_kmh"]:
                c["drop_above_upper_domain"] += 1
                continue
            if v == 0:
                c["flag_v0_kept"] += 1
            if v == 1:
                c["flag_v1_kept"] += 1
            by_seg[sid].append(v)
            c["rows_valid"] += 1
    log["cleaning_counts"] = dict(c)
    return by_seg


def resolve_geometry(segs, wanted: set[str], date: str, offline: bool, log: dict):
    street_ids = sorted({int(segs[s]["street_id"]) for s in wanted if segs[s]["street_id"]})
    ways = fetch_cached("way", street_ids, date, offline, batch=150)
    node_xy: dict[str, tuple[float, float]] = {}
    way_nodes: dict[str, list[str]] = {}
    way_geom: dict[str, list[tuple[float, float]]] = {}
    for w in ways:
        if w.get("type") != "way" or not w.get("geometry"):
            continue
        nodes = [str(n) for n in w.get("nodes", [])]
        geom = [(g["lon"], g["lat"]) if g else None for g in w["geometry"]]
        way_nodes[str(w["id"])] = nodes
        way_geom[str(w["id"])] = geom
        for n, g in zip(nodes, geom):
            if g:
                node_xy[n] = g
    missing = sorted({int(n) for s in wanted for n in (segs[s]["s"], segs[s]["e"]) if n not in node_xy})
    if missing:
        for nd in fetch_cached("node", missing, date, offline, batch=200):
            if nd.get("type") == "node" and "lat" in nd:
                node_xy[str(nd["id"])] = (nd["lon"], nd["lat"])
    geo: dict[str, list] = {}
    method = Counter()
    audit = []
    for sid in sorted(wanted, key=int):
        s = segs[sid]
        coords, how = None, None
        wn = way_nodes.get(s["street_id"])
        if wn and s["s"] in wn and s["e"] in wn:
            i, j = wn.index(s["s"]), wn.index(s["e"])
            sub = wn[min(i, j):max(i, j) + 1]
            pts = [node_xy.get(n) for n in sub]
            if all(pts) and len(pts) >= 2:
                coords = pts if i <= j else pts[::-1]
                how = "way_subpath"
        if coords is None and s["s"] in node_xy and s["e"] in node_xy:
            coords = [node_xy[s["s"]], node_xy[s["e"]]]
            how = "node_pair"
        if coords is None:
            method["missing_node"] += 1
            audit.append((sid, "missing_node", None, s["length"]))
            continue
        L = plen(coords)
        ref = s["length"] or 0.0
        if abs(L - ref) > max(5.0, 0.2 * ref):
            method["length_mismatch"] += 1
            audit.append((sid, "length_mismatch", round(L, 1), ref))
            continue
        if L < 0.5 and ref > 0.5:
            method["degenerate"] += 1
            audit.append((sid, "degenerate", round(L, 1), ref))
            continue
        method[how] += 1
        geo[sid] = coords
        audit.append((sid, how, round(L, 1), ref))
    log["geometry_methods"] = dict(method)
    log["osm_ways_returned"] = len(way_nodes)
    log["osm_street_ids_requested"] = len(street_ids)
    return geo, audit


def merge_segment_lines(seg_ids: list[str], segs: dict, geo: dict) -> list[list[tuple[float, float]]]:
    """Nối các đoạn có node chung (bậc 2) thành polyline; không bao giờ nối qua khoảng trống."""
    edges = [(segs[s]["s"], segs[s]["e"], geo[s]) for s in seg_ids if s in geo]
    deg = Counter()
    for a, b, _ in edges:
        deg[a] += 1
        deg[b] += 1
    lines = [list(c) for _, _, c in edges]
    ends = [[a, b] for a, b, _ in edges]
    changed = True
    while changed:
        changed = False
        idx: dict[str, list[tuple[int, int]]] = defaultdict(list)
        for i, (a, b) in enumerate(ends):
            if lines[i] is None:
                continue
            idx[a].append((i, 0))
            idx[b].append((i, 1))
        for node, lst in idx.items():
            if len(lst) != 2 or deg[node] != 2:
                continue
            (i, ei), (j, ej) = lst
            if i == j:
                continue
            li = lines[i] if ei == 1 else lines[i][::-1]
            lj = lines[j] if ej == 0 else lines[j][::-1]
            na = ends[i][0] if ei == 1 else ends[i][1]
            nb = ends[j][1] if ej == 0 else ends[j][0]
            lines[i] = li + lj[1:]
            ends[i] = [na, nb]
            lines[j] = None
            changed = True
            break
    return [l for l in lines if l]


def outlier_flags(vals: list[float]) -> int:
    n = len(vals)
    if n < CONFIG["outlier_min_n"]:
        return 0
    med = statistics.median(vals)
    mad = statistics.median([abs(v - med) for v in vals])
    if mad > 0:
        return sum(1 for v in vals if abs(0.6745 * (v - med) / mad) > CONFIG["mad_z"])
    q = statistics.quantiles(vals, n=4)
    iqr = q[2] - q[0]
    if iqr <= 0:
        return 0
    lo, hi = q[0] - CONFIG["iqr_k"] * iqr, q[2] + CONFIG["iqr_k"] * iqr
    return sum(1 for v in vals if v < lo or v > hi)


def build(args) -> int:
    log: dict = {"generated_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()}
    seg_path = find_input(args.segments, "segments.csv")
    st_path = find_input(args.status, "segment_status.csv")
    log["inputs"] = {p.name: {"sha256": sha256(p), "bytes": p.stat().st_size} for p in (seg_path, st_path)}
    print(f"Đọc {seg_path.name} …", flush=True)
    segs = load_segments(seg_path)
    log["segments_rows"] = len(segs)
    print(f"Làm sạch {st_path.name} …", flush=True)
    by_seg = clean_status(st_path, segs, log)

    # ---- gán tên, loại top 10, đoạn không tên
    top10 = {name_key(n) for n in CONFIG["top10_excluded_names"]}
    groups: dict[str, list[str]] = defaultdict(list)
    c = Counter()
    for sid, vals in by_seg.items():
        nm = segs[sid]["name"]
        if not nm:
            c["records_unnamed_segment"] += len(vals)
            continue
        k = name_key(nm)
        if k in top10:
            c["records_top10_names_excluded"] += len(vals)
            continue
        groups[k].append(sid)
    log["attribution"] = dict(c)

    wanted = {s for ss in groups.values() for s in ss}
    print(f"Hình học OSM attic cho {len(wanted)} đoạn …", flush=True)
    geo, geo_audit = resolve_geometry(segs, wanted, CONFIG["osm_attic_date"], args.offline, log)

    # ---- tách cụm cùng tên theo topology + khoảng cách
    roads = []
    for key, sids in groups.items():
        parent = {s: s for s in sids}

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a, b):
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[ra] = rb

        by_node: dict[str, list[str]] = defaultdict(list)
        by_way: dict[str, list[str]] = defaultdict(list)
        for s in sids:
            by_node[segs[s]["s"]].append(s)
            by_node[segs[s]["e"]].append(s)
            by_way[segs[s]["street_id"]].append(s)
        for lst in list(by_node.values()) + list(by_way.values()):
            for o in lst[1:]:
                union(lst[0], o)
        clusters: dict[str, list[str]] = defaultdict(list)
        for s in sids:
            clusters[find(s)].append(s)
        cl = list(clusters.values())
        # gộp cụm gần nhau (≤ cluster_merge_m) theo toạ độ đầu mút đoạn có hình học
        pts = [[p for s in c_ if s in geo for p in (geo[s][0], geo[s][-1])] for c_ in cl]
        merged = True
        while merged and len(cl) > 1:
            merged = False
            for i in range(len(cl)):
                for j in range(i + 1, len(cl)):
                    if not pts[i] or not pts[j]:
                        continue
                    d = min(haversine(*a, *b) for a in pts[i][::max(1, len(pts[i]) // 60)] for b in pts[j][::max(1, len(pts[j]) // 60)])
                    if d <= CONFIG["cluster_merge_m"]:
                        cl[i] += cl[j]; pts[i] += pts[j]
                        del cl[j], pts[j]
                        merged = True
                        break
                if merged:
                    break
        names = Counter(segs[s]["name"] for s in sids for _ in by_seg[s])
        display = names.most_common(1)[0][0]
        cl.sort(key=lambda c_: -sum(len(by_seg[s]) for s in c_))
        for k_i, c_ in enumerate(cl):
            vals = [v for s in c_ for v in by_seg[s]]
            road_id = slug(key) + (f"-{k_i + 1}" if len(cl) > 1 else "")
            roads.append({"road_id": road_id, "key": key, "name": display, "segments": c_, "values": vals,
                          "cluster_index": k_i + 1 if len(cl) > 1 else None, "cluster_count": len(cl)})

    # ---- tổng hợp + hình học
    feats, stats_out, audit_rows = [], [], []
    cnt = Counter()
    ids_seen = set()
    for r in sorted(roads, key=lambda x: x["road_id"]):
        rid = r["road_id"]
        while rid in ids_seen:
            rid += "-x"
        ids_seen.add(rid)
        vals = r["values"]
        n = len(vals)
        geo_segs = [s for s in r["segments"] if s in geo]
        mean = sum(vals) / n if n else None
        lines = merge_segment_lines(geo_segs, segs, geo)
        lines = [douglas_peucker(l, CONFIG["simplify_tolerance_m"]) for l in lines]
        interactive = bool(n and lines)
        cnt["roads_total"] += 1
        cnt["roads_interactive" if interactive else ("roads_no_geometry" if n else "roads_no_valid_velocity")] += 1
        cnt["records_in_interactive_roads" if interactive else "records_in_roads_without_geometry"] += n
        audit_rows.append({
            "road_id": rid, "road_name": r["name"], "cluster": r["cluster_index"], "clusters_same_name": r["cluster_count"],
            "segments": len(r["segments"]), "segments_with_geometry": len(geo_segs), "n_valid": n,
            "mean_kmh": round(mean, 4) if mean is not None else None,
            "median_kmh": statistics.median(vals) if n else None,
            "n_v0": sum(1 for v in vals if v == 0), "n_v1": sum(1 for v in vals if v == 1),
            "mean_excl_v_le_1": round(sum(v for v in vals if v > 1) / max(1, sum(1 for v in vals if v > 1)), 4) if any(v > 1 for v in vals) else None,
            "outlier_flags": outlier_flags(vals), "interactive": interactive,
        })
        if not interactive:
            continue
        feats.append({
            "type": "Feature", "id": len(feats) + 1,
            "properties": {"road_id": rid, "name": r["name"]},
            "geometry": {"type": "MultiLineString",
                         "coordinates": [[[round(x, 6), round(y, 6)] for x, y in l] for l in lines]},
        })
        stats_out.append({"road_id": rid, "road_name": r["name"], "mean_velocity_kmh": mean})
    log["roads"] = dict(cnt)
    log["outlier_flags_total"] = sum(a["outlier_flags"] for a in audit_rows)

    # ---- ghi đầu ra
    out = ROOT / "public" / "data"
    (out / "explorer_roads.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "metadata": {"attribution": "Hình học: © OpenStreetMap contributors (ODbL), trạng thái ngày 18/10/2020 (attic) theo node/way của segments.csv",
                     "generated_at": log["generated_at"]},
        "features": feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (out / "explorer_statistics.json").write_text(json.dumps({
        "meta": {"source": "segments.csv + segment_status.csv (dữ liệu khảo sát TP.HCM 2020–2021)",
                 "period": "2020–2021", "status": "cleaned",
                 "definition": "Vận tốc trung bình quan sát = Σv / n trên các bản ghi hợp lệ sau làm sạch (km/h). "
                               "Không phải vận tốc hiện tại; không liên quan tới thời lượng chạy của nhân vật.",
                 "generated_at": log["generated_at"]},
        "roads": stats_out}, ensure_ascii=False, indent=1), encoding="utf-8")
    CACHE.mkdir(parents=True, exist_ok=True)
    (CACHE / "cleaning_log.json").write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")
    with open(CACHE / "road_stats_audit.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(audit_rows[0].keys()))
        w.writeheader(); w.writerows(audit_rows)
    with open(CACHE / "segment_geometry_audit.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f); w.writerow(["segment_id", "method", "geom_length_m", "length_field_m"]); w.writerows(geo_audit)
    (ROOT / "docs" / "explorer_cleaning_config.json").write_text(json.dumps(CONFIG, ensure_ascii=False, indent=2), encoding="utf-8")

    # độ nhạy: ảnh hưởng của v ≤ 1 lên mean các tuyến tương tác
    inter = [a for a in audit_rows if a["interactive"] and a["mean_excl_v_le_1"] is not None]
    diffs = sorted(a["mean_excl_v_le_1"] - a["mean_kmh"] for a in inter)
    log["sensitivity_v_le_1"] = {
        "roads": len(inter),
        "median_increase_kmh": round(statistics.median(diffs), 3) if diffs else None,
        "roads_increase_gt_5kmh": sum(1 for d in diffs if d > 5),
        "max_increase_kmh": round(diffs[-1], 3) if diffs else None,
    }
    (CACHE / "cleaning_log.json").write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")
    write_report(log, audit_rows)
    print(json.dumps({k: log[k] for k in ("cleaning_counts", "attribution", "geometry_methods", "roads",
                                          "outlier_flags_total", "sensitivity_v_le_1")}, ensure_ascii=False, indent=1))
    return 0


def write_report(log: dict, audit: list[dict]) -> None:
    cc, gm, rd = log["cleaning_counts"], log["geometry_methods"], log["roads"]
    inter = [a for a in audit if a["interactive"]]
    split = sorted({a["road_name"] for a in audit if a["clusters_same_name"] and a["clusters_same_name"] > 1})
    sens = log["sensitivity_v_le_1"]
    lines = [
        "# Báo cáo dữ liệu lớp Road Explorer",
        "",
        f"Sinh tự động bởi `scripts/build_explorer.py` lúc {log['generated_at']}. Chỉ chứa số liệu tổng hợp; log chi tiết theo "
        "đường/đoạn nằm ở `data_cache/explorer/` (local, không đưa lên Git).",
        "",
        "## Đầu vào (chỉ đọc, hash không đổi)",
        "",
        "| File | Byte | SHA-256 |", "|---|---:|---|",
        *[f"| {k} | {v['bytes']:,} | `{v['sha256']}` |" for k, v in log["inputs"].items()],
        "",
        f"`segments.csv`: {log['segments_rows']:,} đoạn (có `s_node_id`, `e_node_id`, `street_id` là ID OSM; không có toạ độ). "
        "`segment_status.csv`: bản ghi vận tốc (`segment_id`, `updated_at`, `velocity`).",
        "",
        "## Làm sạch (theo thứ tự áp dụng)",
        "",
        "| Bước | Số dòng |", "|---|---:|",
        f"| Đọc | {cc.get('rows_read', 0):,} |",
        f"| Loại `_id` trùng | {cc.get('drop_duplicate_status_id', 0):,} |",
        f"| Loại velocity không parse được / NaN / Inf | {cc.get('drop_non_finite_or_unparseable', 0):,} |",
        f"| Loại velocity âm | {cc.get('drop_negative', 0):,} |",
        f"| Loại segment_id không có trong segments (orphan) | {cc.get('drop_orphan_segment_id', 0):,} |",
        f"| Loại trùng khoá (segment_id, updated_at) | {cc.get('drop_duplicate_segment_timestamp', 0):,} |",
        f"| Loại v > {CONFIG['upper_domain_kmh']} km/h (vi phạm miền giá trị) | {cc.get('drop_above_upper_domain', 0):,} |",
        f"| **Hợp lệ** | **{cc.get('rows_valid', 0):,}** |",
        f"| — trong đó v = 0 (giữ, gắn cờ) | {cc.get('flag_v0_kept', 0):,} |",
        f"| — trong đó v = 1 (giữ, gắn cờ) | {cc.get('flag_v1_kept', 0):,} |",
        "",
        f"Cờ ngoại lai thống kê (MAD/IQR, KHÔNG loại): {log['outlier_flags_total']:,} bản ghi. "
        f"Lý do loại v > {CONFIG['upper_domain_kmh']}: {CONFIG['upper_domain_reason']}",
        "",
        f"**Độ nhạy v ≤ 1 km/h** (không áp dụng, chỉ để minh bạch): trên {sens['roads']} tuyến tương tác, nếu bỏ các bản ghi "
        f"v ≤ 1 thì mean tăng trung vị {sens['median_increase_kmh']} km/h; {sens['roads_increase_gt_5kmh']} tuyến tăng > 5 km/h; "
        f"tối đa {sens['max_increase_kmh']} km/h. Vì không có căn cứ xác nhận v = 1 là lỗi ghi nhận, các bản ghi này được giữ.",
        "",
        "## Gán bản ghi cho tuyến",
        "",
        f"- Bản ghi của đoạn không có tên: {log['attribution'].get('records_unnamed_segment', 0):,} (không gán).",
        f"- Bản ghi thuộc tên trùng top 10 (để top 10 giữ ưu tiên, không tạo lớp xanh chồng): {log['attribution'].get('records_top10_names_excluded', 0):,}.",
        f"- {CONFIG['name_normalisation']}",
        f"- {CONFIG['same_name_split']}",
        f"- Tên được tách thành nhiều tuyến do ở các khu vực khác nhau: {len(split)}" + (f" (ví dụ: {', '.join(split[:8])})" if split else "") + ".",
        f"- {CONFIG['mean_definition']}",
        "",
        "## Hình học",
        "",
        f"OSM attic ngày {CONFIG['osm_attic_date'][:10]} (ngày tạo bảng segments): yêu cầu {log['osm_street_ids_requested']:,} way, "
        f"nhận {log['osm_ways_returned']:,}. Kiểm tra chiều dài: {CONFIG['geometry_length_tolerance']}.",
        "",
        "| Kết quả theo đoạn | Số đoạn |", "|---|---:|",
        *[f"| {k} | {v:,} |" for k, v in sorted(gm.items())],
        "",
        "## Phủ tương tác",
        "",
        "| | Số tuyến |", "|---|---:|",
        f"| Tổng tuyến (sau tách cụm, ngoài top 10) | {rd.get('roads_total', 0):,} |",
        f"| Tương tác được (có velocity hợp lệ + hình học) | {rd.get('roads_interactive', 0):,} |",
        f"| Có velocity nhưng không có hình học hợp lệ | {rd.get('roads_no_geometry', 0):,} |",
        "",
        f"Bản ghi hợp lệ trong các tuyến tương tác: {rd.get('records_in_interactive_roads', 0):,}; trong tuyến thiếu hình học: "
        f"{rd.get('records_in_roads_without_geometry', 0):,}.",
        "",
        "## Không tái tạo được B6 từ hai file này",
        "",
        "Đếm theo `street_name` của chính hai file này không ra số liệu B6 (ví dụ 'Lý Thường Kiệt' có 4.660 bản ghi, "
        "'Đường Lý Thường Kiệt' 6.726, trong khi B6 ghi 6.726/10.274; 'Trương Định' 1.298/1.506 so với B6 1.047/1.255). "
        "B6 có thể dùng phiên bản/quy tắc làm sạch khác. Theo yêu cầu, top 10 và B6 giữ nguyên, hai nhánh thống kê độc lập; "
        "lớp explorer không áp dụng ngưỡng 500 bản ghi.",
        "",
    ]
    (ROOT / "docs" / "EXPLORER_DATA_REPORT.md").write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--segments")
    ap.add_argument("--status")
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    return build(args)


if __name__ == "__main__":
    sys.exit(main())
