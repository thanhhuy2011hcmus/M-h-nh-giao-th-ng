"""
Kiểm thử pipeline Road Explorer bằng fixture tổng hợp nhỏ (chỉ dùng trong test).

    python -m unittest discover -s tests/data -v
"""
import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import build_explorer as be  # noqa: E402


def write_csv(path: Path, header, rows):
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


class NameTests(unittest.TestCase):
    def test_eth_and_prefix(self):
        self.assertEqual(be.name_key("Nguyễn Ðình Chiểu"), be.name_key("Nguyễn Đình Chiểu"))
        self.assertEqual(be.name_key("Đường 3 Tháng 2"), be.name_key("3 tháng 2"))
        self.assertNotEqual(be.name_key("Quốc lộ 1A"), be.name_key("Quốc lộ 1"))
        self.assertNotEqual(be.name_key("Hẻm 373 Lý Thường Kiệt"), be.name_key("Lý Thường Kiệt"))


class CleaningTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.segs = {"1": {"s": "a", "e": "b", "street_id": "9", "length": 10.0, "name": "Đường A", "type": "tertiary"}}
        write_csv(self.tmp / "st.csv", ["_id", "updated_at", "segment_id", "velocity"], [
            [1, "2020-07-01T00:00:00Z", 1, "0"],      # giữ (có thể là ùn tắc)
            [2, "2020-07-01T00:01:00Z", 1, "1"],      # giữ
            [3, "2020-07-01T00:02:00Z", 1, "4.5"],    # giữ (< 5 km/h vẫn hợp lệ)
            [4, "2020-07-01T00:03:00Z", 1, "abc"],    # loại: không parse
            [5, "2020-07-01T00:04:00Z", 1, "-3"],     # loại: âm
            [6, "2020-07-01T00:05:00Z", 99, "20"],    # loại: orphan
            [7, "2020-07-01T00:02:00Z", 1, "30"],     # loại: trùng (segment, thời điểm)
            [8, "2020-07-01T00:06:00Z", 1, "200"],    # loại: > 120 km/h
            [9, "2020-07-01T00:07:00Z", 1, "nan"],    # loại: NaN
            [9, "2020-07-01T00:08:00Z", 1, "25"],     # loại: _id trùng
            [10, "2020-07-01T00:09:00Z", 1, "120"],   # giữ (biên)
        ])

    def test_rules(self):
        log = {}
        by_seg = be.clean_status(self.tmp / "st.csv", self.segs, log)
        self.assertEqual(sorted(by_seg["1"]), [0.0, 1.0, 4.5, 120.0])
        c = log["cleaning_counts"]
        self.assertEqual(c["rows_read"], 11)
        self.assertEqual(c["drop_non_finite_or_unparseable"], 2)
        self.assertEqual(c["drop_negative"], 1)
        self.assertEqual(c["drop_orphan_segment_id"], 1)
        self.assertEqual(c["drop_duplicate_segment_timestamp"], 1)
        self.assertEqual(c["drop_above_upper_domain"], 1)
        self.assertEqual(c["drop_duplicate_status_id"], 1)
        self.assertEqual(c["flag_v0_kept"], 1)
        self.assertEqual(c["flag_v1_kept"], 1)
        # mean = Σv / n trên bản ghi hợp lệ (trọng số bằng nhau)
        self.assertAlmostEqual(sum(by_seg["1"]) / len(by_seg["1"]), (0 + 1 + 4.5 + 120) / 4)

    def test_outlier_flags_do_not_remove(self):
        vals = [10.0] * 30 + [11.0] * 10 + [90.0]
        self.assertEqual(be.outlier_flags(vals), 1)  # chỉ gắn cờ; caller không loại
        self.assertEqual(be.outlier_flags([5.0] * 30), 0)  # MAD = IQR = 0 → không gắn cờ
        self.assertEqual(be.outlier_flags([5.0] * 5 + [99.0]), 0)  # < 20 quan sát


class MergeTests(unittest.TestCase):
    def test_only_merges_at_shared_nodes(self):
        segs = {"1": {"s": "a", "e": "b"}, "2": {"s": "b", "e": "c"}, "3": {"s": "x", "e": "y"}}
        geo = {"1": [(0, 0), (1, 0)], "2": [(1, 0), (2, 0)], "3": [(5, 0), (6, 0)]}
        lines = be.merge_segment_lines(["1", "2", "3"], segs, geo)
        self.assertEqual(len(lines), 2)  # đoạn 3 rời → không nối giả
        self.assertIn([(0, 0), (1, 0), (2, 0)], [l if l[0] == (0, 0) else l[::-1] for l in lines])


if __name__ == "__main__":
    unittest.main()
