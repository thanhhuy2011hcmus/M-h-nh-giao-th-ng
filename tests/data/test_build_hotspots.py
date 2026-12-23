"""
Kiểm thử các hàm thuần của build_hotspots.py bằng dữ liệu tổng hợp nhỏ (chỉ dùng trong test).

    python -m unittest discover -s tests/data -v
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import build_hotspots as bh  # noqa: E402

# Tuyến giả chạy theo hướng Đông (kinh độ tăng) tại vĩ độ 10.78; 0.001° kinh độ ≈ 109 m.
C = (106.7000, 10.7800)
RUN = [[106.6990 + i * 0.0001, 10.78] for i in range(21)]


def east(m):
    return (C[0] + m / 109.3 * 0.001, C[1])


class NameTests(unittest.TestCase):
    def test_display_name(self):
        self.assertEqual(bh.display_name("Đường Lý Thường Kiệt"), "Lý Thường Kiệt")
        self.assertEqual(bh.display_name("Đường số 14"), "Đường số 14")
        self.assertEqual(bh.display_name("Cao Thắng"), "Cao Thắng")

    def test_near(self):
        n, rule = bh.name_location(C, [RUN], [("Lê Lai", east(30)), ("Phạm Hồng Thái", east(-60))], [], False)
        self.assertEqual(rule, "near")
        self.assertEqual(n, "Gần Lê Lai / Phạm Hồng Thái")

    def test_between_two_sides(self):
        n, rule = bh.name_location(C, [RUN], [("Cao Thắng", east(-250)), ("Trần Minh Quyền", east(290)), ("Xa", east(900))], [], False)
        self.assertEqual((n, rule), ("Đoạn giữa Cao Thắng và Trần Minh Quyền", "between"))

    def test_prefers_street_over_alley(self):
        n, _ = bh.name_location(C, [RUN], [("Hẻm 12 X", east(-120)), ("Lữ Gia", east(-240)), ("Tam Đảo", east(250))], [], False)
        self.assertEqual(n, "Đoạn giữa Lữ Gia và Tam Đảo")

    def test_one_side_distance_and_alley(self):
        self.assertEqual(bh.name_location(C, [RUN], [("Cầu vượt Linh Xuân", east(210))], [], False), ("Cách Cầu vượt Linh Xuân ~200 m", "distance"))
        self.assertEqual(bh.name_location(C, [RUN], [("Lý Thường Kiệt", east(-210))], [], True)[0], "Cách đầu hẻm (Lý Thường Kiệt) ~200 m")

    def test_ward_and_unknown(self):
        self.assertEqual(bh.name_location(C, [RUN], [], [("Phường Linh Xuân", east(100))], False), ("Đoạn qua P. Linh Xuân", "ward"))
        self.assertEqual(bh.name_location(C, [RUN], [], [], False)[1], "unknown")


class GeometryTests(unittest.TestCase):
    def test_cluster_merges_within_radius(self):
        items = [("a", east(0), 10), ("b", east(200), 3), ("c", east(800), 5)]
        cl = bh.cluster(items, 300)
        self.assertEqual([sorted(c["segs"]) for c in cl], [["a", "b"], ["c"]])

    def test_clip_runs(self):
        runs = bh.clip_runs([bh.densify(RUN, 5)], C, 50)
        self.assertEqual(len(runs), 1)
        self.assertTrue(all(bh.be.haversine(*C, *p) <= 50 for p in runs[0]))

    def test_parse_ts_local_day(self):
        self.assertEqual(bh.parse_ts("2020-11-27T18:30:00.000Z").date().isoformat(), "2020-11-28")  # 01:30 giờ VN


if __name__ == "__main__":
    unittest.main()
