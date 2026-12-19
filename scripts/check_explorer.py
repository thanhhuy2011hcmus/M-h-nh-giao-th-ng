#!/usr/bin/env python3
"""
Kiểm chứng ĐỘC LẬP đầu ra Road Explorer (không import build_explorer.py).

- Tính lại vận tốc trung bình cho các tuyến chỉ có một cụm địa lý, trực tiếp từ CSV thô bằng mã viết riêng,
  rồi so với public/data/explorer_statistics.json.
- Kiểm tra đầu ra công khai: không có tuyến top 10, không có giá trị âm/NaN, không chứa timestamp/bản ghi chi tiết,
  hình học hợp lệ và khớp road_id.
- Kiểm tra hash file thô không đổi so với lúc tiền xử lý.

    python scripts/check_explorer.py [--segments PATH] [--status PATH]
"""
import argparse
import csv
import hashlib
import json
import math
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def key(name: str) -> str:
    s = unicodedata.normalize("NFC", name).replace("Ð", "Đ").replace("ð", "đ")
    s = " ".join(s.split()).lower()
    return s[len("đường "):] if s.startswith("đường ") else s


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--segments")
    ap.add_argument("--status")
    a = ap.parse_args()
    pick = lambda cli, n: Path(cli) if cli else next(p for p in (ROOT / "data_raw" / n, ROOT / n) if p.exists())
    seg_p, st_p = pick(a.segments, "segments.csv"), pick(a.status, "segment_status.csv")
    errors = []

    stats = json.loads((ROOT / "public/data/explorer_statistics.json").read_text(encoding="utf-8"))
    gj = json.loads((ROOT / "public/data/explorer_roads.geojson").read_text(encoding="utf-8"))
    log = json.loads((ROOT / "data_cache/explorer/cleaning_log.json").read_text(encoding="utf-8"))

    # 1) hash file thô
    for p in (seg_p, st_p):
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        if h != log["inputs"][p.name]["sha256"]:
            errors.append(f"hash {p.name} đổi kể từ lúc tiền xử lý")
    print("hash file thô:", "khớp" if not errors else "KHÁC")

    # 2) tính lại độc lập theo tên (chỉ áp dụng cho road_id không có hậu tố cụm '-<số>')
    name_of = {}
    with open(seg_p, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            name_of[r["_id"]] = key(r["street_name"]) if r["street_name"] else ""
    sums, cnts, seen = defaultdict(float), defaultdict(int), set()
    ids_seen = set()
    with open(st_p, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["_id"] in ids_seen:
                continue
            ids_seen.add(r["_id"])
            try:
                v = float(r["velocity"])
            except ValueError:
                continue
            if not math.isfinite(v) or v < 0 or v > 120 or r["segment_id"] not in name_of:
                continue
            k2 = (r["segment_id"], r["updated_at"])
            if k2 in seen:
                continue
            seen.add(k2)
            k = name_of[r["segment_id"]]
            sums[k] += v
            cnts[k] += 1
    pub = {r["road_id"]: r for r in stats["roads"]}
    multi = {rid.rsplit("-", 1)[0] for rid in pub if rid.rsplit("-", 1)[-1].isdigit()}
    checked = mismatched = 0
    worst = 0.0
    for rid, r in pub.items():
        k = key(r["road_name"])
        # road_id có hậu tố cụm "-<số>" (có thể kèm "-x" khi hai biến thể tên trùng slug) → tuyến nhiều cụm,
        # kiểm tra riêng bên dưới; ở đây chỉ so tuyến một cụm.
        if re.search(r"-\d+(-x)*$", rid) or k not in cnts:
            continue
        # tên chỉ có một cụm: mean công khai phải bằng mean tính lại theo tên
        mine = sums[k] / cnts[k]
        d = abs(mine - r["mean_velocity_kmh"])
        worst = max(worst, d)
        checked += 1
        if d > 1e-9:
            mismatched += 1
            if mismatched <= 5:
                errors.append(f"{rid}: công khai {r['mean_velocity_kmh']:.6f} ≠ tính lại {mine:.6f}")
    print(f"tính lại độc lập: {checked} tuyến một cụm, lệch tối đa {worst:.2e} km/h, sai khác {mismatched}")
    # Tuyến nhiều cụm: mean của cả tên (tính độc lập) phải nằm trong [min, max] mean các cụm công khai
    # — điều kiện cần của trung bình có trọng số. Chỉ áp dụng khi mọi bản ghi của tên đều thuộc các cụm công khai
    # không kiểm được ở đây, nên đây là kiểm tra cảnh báo (không tính lỗi) nếu tên có cụm thiếu hình học.
    by_name = defaultdict(list)
    for rid, r in pub.items():
        if re.search(r"-\d+(-x)*$", rid):
            by_name[key(r["road_name"])].append(r["mean_velocity_kmh"])
    inside = outside = 0
    for k, ms in by_name.items():
        if k not in cnts:
            continue
        mine = sums[k] / cnts[k]
        if min(ms) - 1e-9 <= mine <= max(ms) + 1e-9:
            inside += 1
        else:
            outside += 1
    print(f"tuyến nhiều cụm: {len(by_name)} tên; mean cả tên nằm giữa min–max các cụm ở {inside} tên, "
          f"ngoài khoảng ở {outside} tên (có thể do cụm thiếu hình học không được công khai)")

    # 3) kiểm tra đầu ra công khai
    top10 = {key(n) for n in ["Trương Định", "Nguyễn Thị Minh Khai", "Lý Thường Kiệt", "Nguyễn Đình Chiểu",
                              "Hẻm 373 Lý Thường Kiệt", "Nguyễn Kiệm", "Võ Văn Kiệt", "3 Tháng 2", "Quốc Lộ 1", "Tô Hiến Thành"]}
    for r in stats["roads"]:
        m = r["mean_velocity_kmh"]
        if not (isinstance(m, (int, float)) and math.isfinite(m) and 0 <= m <= 120):
            errors.append(f"{r['road_id']}: mean không hợp lệ {m}")
        if key(r["road_name"]) in top10:
            errors.append(f"{r['road_id']}: trùng top 10")
        if set(r) - {"road_id", "road_name", "mean_velocity_kmh"}:
            errors.append(f"{r['road_id']}: có trường thừa {set(r)}")
    gids = {f["properties"]["road_id"] for f in gj["features"]}
    if gids != set(pub):
        errors.append(f"road_id hình học ≠ thống kê ({len(gids ^ set(pub))} khác)")
    for f in gj["features"]:
        for line in f["geometry"]["coordinates"]:
            if len(line) < 2 or not all(106.3 < x < 107.1 and 10.3 < y < 11.2 for x, y in line):
                errors.append(f"{f['properties']['road_id']}: hình học ngoài vùng hoặc < 2 điểm")
                break
    raw = (ROOT / "public/data/explorer_statistics.json").read_text(encoding="utf-8")
    if "updated_at" in raw or "2020-0" in raw.replace("2020–2021", ""):
        errors.append("đầu ra công khai có vẻ chứa timestamp")
    print(f"đầu ra công khai: {len(pub)} tuyến, {len(gj['features'])} feature")
    for e in errors:
        print("✘", e)
    print("KẾT QUẢ:", "ĐẠT" if not errors else f"{len(errors)} lỗi")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
