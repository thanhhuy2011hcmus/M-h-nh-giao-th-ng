#!/usr/bin/env python3
"""
Kiểm định dữ liệu đầu vào của Saigon Traffic Atlas.

Kiểm tra:
  1. traffic_statistics.json khớp nguyên văn bảng B6 (thứ tự, tên, số đếm, tỷ lệ hiển thị).
  2. Ràng buộc logic: 10 ID duy nhất, rank 1–10, số nguyên không âm, congested ≤ sample,
     sample ≥ 500, tỷ lệ hữu hạn; so sánh tỷ lệ tính lại với tỷ lệ nguồn (báo cáo, không sửa).
  3. roads.geojson: ID liên kết đúng, CRS hợp lệ ([lon, lat] trong vùng TP.HCM), ≥ 2 điểm phân biệt,
     không có NaN, focus_point nằm trên/sát hình học.
  4. road_geometry_report.json: đủ 10 tuyến, trạng thái hợp lệ, provenance đầy đủ.
  5. Kiểm tra riêng: Hẻm 373 không trùng hình học Lý Thường Kiệt; Quốc Lộ 1 không phải verified.

Thoát với mã 1 nếu có lỗi. Ghi data_cache/validation_report.json.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"

# Bảng B6 chép từ đồ án — nguồn chuẩn để đối chiếu.
B6 = [
    (1, "Trương Định", 1047, 1255, 83.43),
    (2, "Nguyễn Thị Minh Khai", 513, 622, 82.48),
    (3, "Lý Thường Kiệt", 6726, 10274, 65.47),
    (4, "Nguyễn Đình Chiểu", 354, 632, 56.01),
    (5, "Hẻm 373 Lý Thường Kiệt", 500, 1052, 47.53),
    (6, "Nguyễn Kiệm", 416, 1000, 41.60),
    (7, "Võ Văn Kiệt", 338, 841, 40.19),
    (8, "3 Tháng 2", 875, 2603, 33.62),
    (9, "Quốc Lộ 1", 152, 543, 27.99),
    (10, "Tô Hiến Thành", 456, 1633, 27.92),
]
STATUSES = {"verified_reference", "ambiguous_reference", "unavailable"}
HCMC_BOX = (106.3, 10.3, 107.1, 11.2)  # lon_min, lat_min, lon_max, lat_max — kiểm tra thô


class Checker:
    def __init__(self):
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.passed: list[str] = []

    def ok(self, cond: bool, msg: str, warn: bool = False):
        if cond:
            self.passed.append(msg)
        elif warn:
            self.warnings.append(msg)
        else:
            self.errors.append(msg)


def dist_m(a, b):
    kx = 111320.0 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 110574.0)


def point_seg_m(p, a, b):
    kx = 111320.0 * math.cos(math.radians(p[1]))
    ax, ay = (a[0] - p[0]) * kx, (a[1] - p[1]) * 110574.0
    bx, by = (b[0] - p[0]) * kx, (b[1] - p[1]) * 110574.0
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / L2))
    return math.hypot(ax + t * dx, ay + t * dy)


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    c = Checker()
    rate_table = []

    # ---------------------------------------------------------------- 1–2. thống kê
    stats = json.loads((DATA / "traffic_statistics.json").read_text(encoding="utf-8"))
    roads = stats["roads"]
    c.ok(len(roads) == 10, f"Có đúng 10 dòng thống kê (thực tế {len(roads)})")
    ids = [r["id"] for r in roads]
    c.ok(len(set(ids)) == len(ids), "ID thống kê duy nhất")
    c.ok(sorted(r["rank"] for r in roads) == list(range(1, 11)), "Rank là 1..10 không trùng")
    c.ok(stats["meta"].get("clean_record_total_dataset") == 82158, "Tổng bản ghi sạch nguồn = 82.158")
    for r, (rank, name, cong, samp, rate) in zip(sorted(roads, key=lambda x: x["rank"]), B6):
        tag = f"#{rank} {name}"
        c.ok(r["rank"] == rank and r["road_name"] == name, f"{tag}: đúng thứ hạng và tên B6")
        c.ok(r["congested_count"] == cong and r["sample_count"] == samp, f"{tag}: số đếm khớp B6 ({cong}/{samp})")
        c.ok(abs(r["reported_rate_pct"] - rate) < 1e-9, f"{tag}: tỷ lệ hiển thị khớp B6 ({rate})")
        for k in ("congested_count", "sample_count"):
            v = r[k]
            c.ok(isinstance(v, int) and v >= 0, f"{tag}: {k} là số nguyên không âm")
        c.ok(r["congested_count"] <= r["sample_count"], f"{tag}: congested ≤ sample")
        c.ok(r["sample_count"] >= 500, f"{tag}: sample ≥ 500 (điều kiện lọc)")
        computed = 100.0 * r["congested_count"] / r["sample_count"]
        c.ok(math.isfinite(computed), f"{tag}: tỷ lệ hữu hạn")
        diff = round(computed, 2) - r["reported_rate_pct"]
        rate_table.append({"rank": rank, "road_name": name, "computed_rate_pct": round(computed, 4),
                           "computed_rounded_2dp": round(computed, 2), "reported_rate_pct": r["reported_rate_pct"],
                           "diff_after_rounding": round(diff, 4)})
        c.ok(abs(diff) < 0.005, f"{tag}: tỷ lệ tính lại {computed:.4f}% làm tròn khớp nguồn", warn=True)
    ranked = sorted(roads, key=lambda x: x["rank"])
    c.ok(all(ranked[i]["reported_rate_pct"] >= ranked[i + 1]["reported_rate_pct"] for i in range(9)),
         "Tỷ lệ giảm dần theo hạng")

    # ---------------------------------------------------------------- 3. geojson
    gj = json.loads((DATA / "roads.geojson").read_text(encoding="utf-8"))
    feats = {f["id"]: f for f in gj["features"]}
    c.ok(set(feats) <= set(ids), "Mọi feature GeoJSON liên kết tới một ID thống kê")
    c.ok("OpenStreetMap" in gj.get("metadata", {}).get("attribution", ""), "GeoJSON có attribution OSM")
    for fid, f in feats.items():
        g = f["geometry"]
        c.ok(g["type"] in ("LineString", "MultiLineString"), f"{fid}: kiểu hình học hợp lệ")
        lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        bad = 0
        for line in lines:
            distinct = {(round(p[0], 7), round(p[1], 7)) for p in line}
            if len(line) < 2 or len(distinct) < 2:
                bad += 1
            for lon, lat in line:
                if not (math.isfinite(lon) and math.isfinite(lat)):
                    bad += 1
                elif not (HCMC_BOX[0] <= lon <= HCMC_BOX[2] and HCMC_BOX[1] <= lat <= HCMC_BOX[3]):
                    bad += 1
        c.ok(bad == 0, f"{fid}: tọa độ hữu hạn, thứ tự [lon,lat] trong vùng TP.HCM, mỗi polyline ≥ 2 điểm phân biệt")
        fp = f["properties"].get("focus_point")
        if fp:
            d = min(point_seg_m(fp, l[i], l[i + 1]) for l in lines for i in range(len(l) - 1))
            c.ok(d < 15, f"{fid}: focus_point nằm trên hình học trình diễn (lệch {d:.1f} m)")

    # ---------------------------------------------------------------- 4. report
    rep = json.loads((DATA / "road_geometry_report.json").read_text(encoding="utf-8"))
    rmap = {r["road_id"]: r for r in rep["roads"]}
    c.ok(set(rmap) == set(ids), "Báo cáo hình học có đủ 10 tuyến")
    for rid in ids:
        r = rmap.get(rid)
        if not r:
            continue
        c.ok(r["verification_status"] in STATUSES, f"{rid}: trạng thái hợp lệ ({r['verification_status']})")
        has_geom = rid in feats
        c.ok(has_geom == (r["verification_status"] != "unavailable"),
             f"{rid}: trạng thái khớp việc có/không có hình học")
        if has_geom:
            for k in ("source", "source_url", "retrieved_at", "osm_way_ids", "matched_names",
                      "verification_notes", "geometry_scope", "bounds", "focus_point"):
                c.ok(bool(r.get(k)), f"{rid}: provenance có trường {k}")

    # ---------------------------------------------------------------- 5. kiểm tra riêng
    if "hem-373-ly-thuong-kiet" in feats and "ly-thuong-kiet" in feats:
        h_ids = set(rmap["hem-373-ly-thuong-kiet"]["osm_way_ids"])
        l_ids = set(rmap["ly-thuong-kiet"]["osm_way_ids"])
        c.ok(not (h_ids & l_ids), "Hẻm 373 không dùng chung way OSM với Lý Thường Kiệt")
        c.ok(all("373" in n for n in rmap["hem-373-ly-thuong-kiet"]["matched_names"]),
             "Hẻm 373: mọi tên khớp đều chứa '373'")
        hl = rmap["hem-373-ly-thuong-kiet"].get("reference_length_m", 0)
        ll = rmap["ly-thuong-kiet"].get("reference_length_m", 0)
        c.ok(hl < ll / 4, f"Hẻm 373 ngắn hơn nhiều so với Lý Thường Kiệt ({hl} m vs {ll} m)")
    if "quoc-lo-1" in rmap:
        c.ok(rmap["quoc-lo-1"]["verification_status"] != "verified_reference",
             "Quốc Lộ 1 không được gắn verified khi chưa có segment gốc")

    verified_3d = sum(1 for r in rmap.values() if r["verification_status"] != "unavailable")
    out = {
        "passed": len(c.passed), "warnings": c.warnings, "errors": c.errors,
        "roads_with_geometry": verified_3d,
        "status_summary": {s: sum(1 for r in rmap.values() if r["verification_status"] == s) for s in STATUSES},
        "rate_check": rate_table,
    }
    (ROOT / "data_cache").mkdir(exist_ok=True)
    (ROOT / "data_cache" / "validation_report.json").write_text(json.dumps(out, ensure_ascii=False, indent=2),
                                                               encoding="utf-8")
    print(f"✔ {len(c.passed)} kiểm tra đạt")
    for w in c.warnings:
        print(f"⚠ {w}")
    for e in c.errors:
        print(f"✘ {e}")
    print(f"Tuyến có hình học: {verified_3d}/10 — {out['status_summary']}")
    print("Đối chiếu tỷ lệ (tính lại → nguồn):")
    for t in rate_table:
        print(f"  #{t['rank']:>2} {t['road_name']:<24} {t['computed_rate_pct']:>8.4f}% → {t['reported_rate_pct']:.2f}%  Δ={t['diff_after_rounding']:+.2f}")
    return 1 if c.errors else 0


if __name__ == "__main__":
    sys.exit(main())
