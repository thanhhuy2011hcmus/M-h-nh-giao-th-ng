"""
Điểm nghẽn thường xuyên trên 10 tuyến của B6 (tính năng "Xem điểm nghẽn thường xuyên").

Đầu vào (không sửa):
    segments.csv            _id, s_node_id, e_node_id, length, street_name, ...
    segment_status.csv      _id, updated_at, segment_id, velocity
    public/data/traffic_statistics.json   10 tên đường B6
    public/data/roads.geojson             hình học tham chiếu của 10 tuyến
    data_cache/hotspots/osm_nodes.json    toạ độ node OSM (cache; --fetch để bổ sung node thiếu qua Overpass)

Đầu ra:
    public/data/hotspots.json

Cách tính (chi tiết trong docs/HOTSPOTS.md):
    1. Làm sạch bản ghi giống build_explorer.py; một bản ghi ùn tắc khi velocity < 5 km/h.
    2. Gom các segment có bản ghi ùn tắc của cùng tên đường (chuẩn hoá như B6) thành "vị trí" (cụm ≤ 300 m).
    3. Vị trí "thường xuyên" = có ùn tắc ở ≥ 3 ngày khác nhau (theo giờ Việt Nam). Hiện tối đa 5 vị trí/tuyến.
       Tuyến không có vị trí nào đạt ngưỡng → hiện 1 vị trí kẹt nặng nhất, gắn nhãn "kẹt lớn 1 lần".
    4. Mỗi vị trí hiển thị là đoạn ~300 m (bán kính 150 m) của tuyến tham chiếu quanh tâm vị trí.
    5. Tên vị trí suy từ các đường giao chung node trong segments.csv (không dùng dịch vụ tra địa chỉ).

    python scripts/build_hotspots.py            # chỉ dùng cache
    python scripts/build_hotspots.py --fetch    # bổ sung toạ độ node còn thiếu qua Overpass
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_explorer as be  # noqa: E402  (dùng lại quy tắc chuẩn hoá tên + làm sạch)

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data_cache" / "hotspots"
NODE_CACHE = CACHE / "osm_nodes.json"
OUT = ROOT / "public" / "data" / "hotspots.json"

PARAMS = {
    "congested_below_kmh": 5,
    "frequent_min_days": 3,
    "cluster_merge_m": 300,
    "stretch_radius_m": 150,
    "max_shown_per_road": 5,
    "near_cross_m": 100,
    "between_cross_max_m": 600,
    "single_cross_max_m": 500,
    "reference_max_offset_m": 60,
    "approx_node_max_hop_m": 150,
    "approx_node_max_hops": 6,
    "timezone": "UTC+7 (Asia/Ho_Chi_Minh)",
    "osm_attic_dates": ["2020-10-18T13:30:00Z", "2020-07-01T00:00:00Z"],
}
VN = dt.timezone(dt.timedelta(hours=7))
ADMIN = re.compile(r"^(phường|quận|huyện|xã|thị xã|thành phố|tp)\b", re.I)


# ----------------------------------------------------------------------------- helpers (thuần, có test)

def display_name(name: str) -> str:
    """Bỏ tiền tố 'Đường ' cho gọn, trừ 'Đường số N' (tên thật của đường)."""
    n = be.fix_name(name)
    if re.match(r"^đường\s+số\b", n.lower()):
        return n
    return re.sub(r"^Đường\s+", "", n)


def parse_ts(s: str) -> dt.datetime:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(VN)


def densify(line, step=12.0):
    out = [list(line[0])]
    for a, b in zip(line, line[1:]):
        n = max(1, int(be.haversine(*a, *b) / step))
        for k in range(1, n + 1):
            out.append([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    return out


def clip_runs(lines, center, radius):
    """Các đoạn liên tục của `lines` (đã densify) nằm trong bán kính `radius` quanh `center`."""
    runs = []
    for l in lines:
        cur = []
        for p in l:
            if be.haversine(*center, *p) <= radius:
                cur.append(p)
            elif cur:
                runs.append(cur)
                cur = []
        if cur:
            runs.append(cur)
    return [r for r in runs if len(r) >= 3]


def local_xy(c, p):
    return ((p[0] - c[0]) * 111320 * math.cos(math.radians(c[1])), (p[1] - c[1]) * 110540)


def name_location(center, runs, cross, wards, is_alley, P=PARAMS):
    """
    Tên dễ hiểu cho một vị trí. cross: [(tên, (lng, lat))] đường giao chung node; wards: tương tự cho phường.
    Thứ tự: 'Gần A / B' (≤100 m) → 'Đoạn giữa A và B' (hai phía, ≤600 m) → 'Cách A ~N m' → 'Đoạn qua P. X'.
    Trả về (tên, quy_tắc).
    """
    best = {}
    ux, uy = 1.0, 0.0
    if runs:
        rr = max(runs, key=len)
        a, b = local_xy(center, rr[0]), local_xy(center, rr[-1])
        L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1.0
        ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    for nm, p in cross:
        dn = display_name(nm)
        d = be.haversine(*center, *p)
        if dn not in best or d < best[dn][0]:
            x, y = local_xy(center, p)
            best[dn] = (d, x * ux + y * uy)
    is_hem = lambda n: n.lower().startswith("hẻm")  # noqa: E731  — ưu tiên tên đường hơn tên hẻm
    order = sorted(best.items(), key=lambda kv: (is_hem(kv[0]), kv[1][0]))
    close = [n for n, (d, _) in order if d <= P["near_cross_m"]]
    if close:
        return "Gần " + " / ".join(close[:2]), "near"
    pref = lambda L: sorted(L, key=lambda x: (is_hem(x[1]), x[0]))  # noqa: E731
    neg = pref([(d, n) for n, (d, t) in best.items() if t < 0 and d <= P["between_cross_max_m"]])
    pos = pref([(d, n) for n, (d, t) in best.items() if t > 0 and d <= P["between_cross_max_m"]])
    if neg and pos and neg[0][1] != pos[0][1]:
        return f"Đoạn giữa {neg[0][1]} và {pos[0][1]}", "between"
    one = pref(neg + pos)
    if one and one[0][0] <= P["single_cross_max_m"]:
        d, n = one[0]
        dd = int(round(d / 50) * 50)
        return (f"Cách đầu hẻm ({n}) ~{dd} m" if is_alley else f"Cách {n} ~{dd} m"), "distance"
    if wards:
        w = min(wards, key=lambda x: be.haversine(*center, *x[1]))
        return "Đoạn qua " + re.sub(r"^Phường\s+", "P. ", be.fix_name(w[0])), "ward"
    return "Đoạn chưa xác định giao lộ", "unknown"


def cluster(items, merge_m):
    """items: [(segment_id, mid, weight)] → cụm theo thứ tự trọng số giảm dần (tâm = segment nặng nhất)."""
    out = []
    for sid, mid, _w in sorted(items, key=lambda x: -x[2]):
        for c in out:
            if be.haversine(*c["mid"], *mid) < merge_m:
                c["segs"].append(sid)
                break
        else:
            out.append({"mid": mid, "segs": [sid]})
    return out


# ----------------------------------------------------------------------------- dữ liệu

def load_status(path: Path, segs: dict):
    """Cùng quy tắc làm sạch như build_explorer.clean_status, nhưng giữ cả thời điểm."""
    out = defaultdict(list)
    seen_ids, seen_keys = set(), set()
    upper = be.CONFIG["upper_domain_kmh"]
    with open(path, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["_id"] in seen_ids:
                continue
            seen_ids.add(r["_id"])
            v = be.parse_velocity(r["velocity"])
            sid = r["segment_id"]
            if v is None or v < 0 or sid not in segs:
                continue
            key = (sid, r["updated_at"])
            if key in seen_keys or v > upper:
                continue
            seen_keys.add(key)
            out[sid].append((parse_ts(r["updated_at"]), v))
    return out


def fetch_nodes(ids, nodes):
    for date in PARAMS["osm_attic_dates"]:
        need = [i for i in ids if i not in nodes]
        for k in range(0, len(need), 700):
            batch = need[k:k + 700]
            q = f'[out:json][timeout:150][date:"{date}"];node(id:{",".join(map(str, batch))});out;'
            for e in be.overpass(q).get("elements", []):
                if e.get("type") == "node" and "lat" in e:
                    nodes[int(e["id"])] = [e["lon"], e["lat"]]
    return nodes


def approximate_missing(nodes, segments):
    """Node không có trong lịch sử OSM: lấy vị trí node kề (≤150 m/bước, ≤6 bước). Trả về tập node xấp xỉ."""
    adj = defaultdict(list)
    for s in segments.values():
        L = s["length"] if s["length"] is not None else 1e9
        adj[s["s"]].append((s["e"], L))
        adj[s["e"]].append((s["s"], L))
    approx = set()
    for _ in range(PARAMS["approx_node_max_hops"]):
        add = {}
        for n, nb in adj.items():
            if n in nodes:
                continue
            cand = [(L, m) for m, L in nb if m in nodes and L <= PARAMS["approx_node_max_hop_m"]]
            if cand:
                add[n] = nodes[min(cand)[1]]
        if not add:
            break
        nodes.update(add)
        approx |= set(add)
    return approx


def build(args) -> int:
    segs_path = be.find_input(args.segments, "segments.csv")
    st_path = be.find_input(args.status, "segment_status.csv")
    stats = json.loads((ROOT / "public" / "data" / "traffic_statistics.json").read_text(encoding="utf-8"))["roads"]
    geo = {f["properties"]["road_id"]: f for f in json.loads((ROOT / "public" / "data" / "roads.geojson").read_text(encoding="utf-8"))["features"]}

    raw = be.load_segments(segs_path)
    segs = {sid: {**s, "s": int(s["s"]), "e": int(s["e"]), "key": be.name_key(s["name"])} for sid, s in raw.items()}
    by_seg = load_status(st_path, segs)

    keys = {be.name_key(r["road_name"]) for r in stats}
    want = {n for s in segs.values() if s["key"] in keys for n in (s["s"], s["e"])}
    nodes = {int(k): v for k, v in json.loads(NODE_CACHE.read_text(encoding="utf-8")).items()} if NODE_CACHE.exists() else {}
    if args.fetch:
        fetch_nodes(sorted(want), nodes)
        CACHE.mkdir(parents=True, exist_ok=True)
        NODE_CACHE.write_text(json.dumps({str(k): v for k, v in sorted(nodes.items())}), encoding="utf-8")
    real = sum(1 for n in want if n in nodes)
    approx = approximate_missing(nodes, segs)

    by_node_other = defaultdict(list)  # node → [(key, tên)] của mọi segment
    for s in segs.values():
        for n in (s["s"], s["e"]):
            by_node_other[n].append((s["key"], s["name"]))

    roads_out = []
    for r in stats:
        k = be.name_key(r["road_name"])
        mine = {sid: s for sid, s in segs.items() if s["key"] == k}
        rnodes = {n for s in mine.values() for n in (s["s"], s["e"])}
        cross, wards = [], []
        for n in rnodes:
            if n not in nodes:
                continue
            for kk, nm in by_node_other[n]:
                if kk != k and nm:
                    (wards if ADMIN.match(nm) else cross).append((nm, nodes[n]))
        recs = [(sid, t, v) for sid in mine for t, v in by_seg.get(sid, [])]
        slow_by_seg = defaultdict(int)
        for sid, _t, v in recs:
            if v < PARAMS["congested_below_kmh"]:
                slow_by_seg[sid] += 1
        items, lost = [], 0
        for sid, n in slow_by_seg.items():
            s = mine[sid]
            if s["s"] in nodes and s["e"] in nodes:
                a, b = nodes[s["s"]], nodes[s["e"]]
                items.append((sid, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), n))
            else:
                lost += n
        lines = [densify(l) for l in geo[r["id"]]["geometry"]["coordinates"]] if r["id"] in geo else []
        locs = []
        for c in cluster(items, PARAMS["cluster_merge_m"]):
            sset = set(c["segs"])
            rr = [(t, v) for sid, t, v in recs if sid in sset]
            slow = [t for t, v in rr if v < PARAMS["congested_below_kmh"]]
            locs.append({
                "center": [round(c["mid"][0], 6), round(c["mid"][1], 6)],
                "segment_ids": sorted(int(x) for x in c["segs"]),
                "days": len({t.date() for t in slow}),
                "congested": len(slow), "records": len(rr),
                "first": min(slow).isoformat(timespec="minutes"), "last": max(slow).isoformat(timespec="minutes"),
                "approx_position": any(mine[x]["s"] in approx or mine[x]["e"] in approx for x in c["segs"]),
            })
        locs.sort(key=lambda o: (-o["days"], -o["congested"]))
        freq = [o for o in locs if o["days"] >= PARAMS["frequent_min_days"]]
        if freq:
            mode, shown = "frequent", freq[:PARAMS["max_shown_per_road"]]
        elif locs:
            mode, shown = "single_event", [max(locs, key=lambda o: o["congested"])]
        else:
            mode, shown = "none", []
        for i, o in enumerate(shown, 1):
            c = tuple(o["center"])
            runs = clip_runs(lines, c, PARAMS["stretch_radius_m"])
            off = min((be.haversine(*c, *p) for l in lines for p in l), default=1e9)
            if runs and off <= PARAMS["reference_max_offset_m"]:
                o["geometry_source"] = "reference"
            else:
                sl = [[nodes[s["s"]], nodes[s["e"]]] for s in mine.values() if s["s"] in nodes and s["e"] in nodes
                      and be.haversine(*c, *nodes[s["s"]]) <= PARAMS["stretch_radius_m"]
                      and be.haversine(*c, *nodes[s["e"]]) <= PARAMS["stretch_radius_m"]]
                runs = [densify(x, 6) for x in sl]
                o["geometry_source"] = "segments"
            o["reference_offset_m"] = round(off) if off < 1e9 else None
            o["lines"] = [[[round(p[0], 6), round(p[1], 6)] for p in run] for run in runs]
            o["name"], o["name_rule"] = name_location(c, runs, cross, wards, k.startswith("hẻm"))
            o["rank"] = i
        roads_out.append({
            "road_id": r["id"], "road_name": r["road_name"], "mode": mode,
            "records": len(recs), "congested": sum(slow_by_seg.values()),
            "congested_without_position": lost,
            "location_count": len(locs), "frequent_count": len(freq),
            "hotspots": shown,
        })
        print(f"{r['id']:24s} {mode:13s} vị trí={len(locs):2d} thường xuyên={len(freq):2d} "
              + " | ".join(f"{o['name']} ({o['days']} ngày)" for o in shown))

    out = {
        "meta": {
            "title": "Điểm nghẽn thường xuyên trên 10 tuyến B6",
            "generated_by": "scripts/build_hotspots.py",
            "source": "segments.csv + segment_status.csv (dữ liệu khảo sát TP.HCM 2020–2021); toạ độ node: OpenStreetMap (ODbL), bản lịch sử",
            "params": PARAMS,
            "definitions": {
                "congested": "Bản ghi có velocity < 5 km/h (cùng ngưỡng B6).",
                "location": "Cụm các segment có bản ghi ùn tắc của cùng tên đường, cách nhau < 300 m.",
                "frequent": "Vị trí có bản ghi ùn tắc ở ≥ 3 ngày khác nhau (giờ Việt Nam).",
                "single_event": "Tuyến không có vị trí nào đạt ngưỡng: hiện vị trí có nhiều bản ghi ùn tắc nhất, nhãn 'kẹt lớn 1 lần'.",
                "stretch": "Đoạn hiển thị = phần tuyến tham chiếu trong bán kính 150 m quanh tâm vị trí (chỉ để trình bày).",
                "name_rules": {
                    "near": "Có đường giao chung node trong 100 m → 'Gần A / B'.",
                    "between": "Đường giao gần nhất ở hai phía (≤ 600 m) → 'Đoạn giữa A và B'.",
                    "distance": "Chỉ có một phía (≤ 500 m) → 'Cách A ~N m' (hẻm: 'Cách đầu hẻm (A) ~N m').",
                    "ward": "Không có đường giao → tên phường.",
                },
            },
            "node_coverage": {"wanted": len(want), "from_osm": real, "approximated_total": len(approx)},
            "limitations": [
                "Số bản ghi theo tên đường có thể khác B6 ở một số tuyến: B6 có bước làm sạch riêng chưa tái tạo được; thống kê B6 trên panel giữ nguyên.",
                "Một số node không có trong lịch sử OSM được đặt theo node kề (approx_position = true).",
                "Tên vị trí suy từ dữ liệu segments.csv, không phải địa chỉ chính thức.",
                "Dữ liệu lịch sử, không phải giao thông thời gian thực.",
            ],
        },
        "roads": roads_out,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Đã ghi {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.0f} KB); node OSM {real}/{len(want)}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--segments")
    ap.add_argument("--status")
    ap.add_argument("--fetch", action="store_true", help="bổ sung toạ độ node thiếu qua Overpass")
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    return build(args)


if __name__ == "__main__":
    raise SystemExit(main())
