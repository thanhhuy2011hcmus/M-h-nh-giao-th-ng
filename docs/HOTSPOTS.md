# Xem điểm nghẽn thường xuyên

Tính năng **thêm** (tuỳ chọn) cho 10 tuyến B6. Khi chọn một tuyến, cuối panel chi tiết có nút **"Xem điểm nghẽn thường xuyên"**. Bấm vào thì:

- tuyến đang chọn hạ xuống, các tuyến khác (top 10, tuyến có dữ liệu, phạm vi khảo sát) tạm ẩn, xe máy dừng;
- chỉ còn các **đoạn điểm nghẽn** nổi lên, vẽ bằng **đúng lớp 3D và kiểu đường mặt đất** của tuyến (dải nổi + quầng sáng + đường trắng dưới đất + vạch dẫn);
- mỗi đoạn có nhãn số + tên vị trí; panel liệt kê vị trí, số ngày có ùn tắc, số bản ghi;
- chú giải góc dưới đổi sang giải thích chế độ này.

Bấm lại (**"Hiện lại toàn tuyến"**) → mọi thứ về đúng như trước (tuyến nổi lại, camera, xe máy, chú giải, các lớp). Đổi tuyến, **Tổng quan**, **Esc**, chọn tuyến ngoài top 10 hay tìm kiếm khi đang bật đều thoát chế độ sạch sẽ.

Ảnh thật: `docs/screenshots/diem-nghen-01-truong-dinh.png` … `diem-nghen-10-to-hien-thanh.png` (sinh bởi `npm run e2e:hotspots`).

## Cách tính (`scripts/build_hotspots.py` → `public/data/hotspots.json`)

| Bước | Quy tắc |
|---|---|
| Làm sạch | Giống `build_explorer.py`: bỏ `_id` trùng, velocity không hữu hạn/âm/> 120 km/h, segment không tồn tại, trùng (segment_id, updated_at). |
| Ùn tắc | velocity < 5 km/h (cùng ngưỡng B6). |
| Gộp tên | `name_key` của `build_explorer.py` (NFC, Ð→Đ, bỏ "Đường ", không phân biệt hoa thường) — cùng cách gộp tên như B6. |
| Vị trí | Gom các segment có bản ghi ùn tắc của cùng tên đường, cách nhau < 300 m (tâm = segment nhiều bản ghi ùn tắc nhất). |
| Thường xuyên | Vị trí có ùn tắc ở **≥ 3 ngày khác nhau** (giờ Việt Nam). Hiện tối đa 5 vị trí/tuyến, xếp theo số ngày rồi số bản ghi. |
| Không có vị trí thường xuyên | Hiện 1 vị trí có nhiều bản ghi ùn tắc nhất, dải màu nhạt, panel ghi "Kẹt lớn 1 lần · ngày, giờ" (hiện chỉ Võ Văn Kiệt). |
| Đoạn hiển thị | Phần tuyến tham chiếu (`roads.geojson`) trong bán kính 150 m quanh tâm (~300 m). Nếu tâm lệch tuyến tham chiếu > 60 m → dùng chính các segment quanh tâm. |
| Toạ độ node | `data_cache/hotspots/osm_nodes.json` (OSM lịch sử 2020-10-18, bổ sung 2020-07-01). Node không có trong lịch sử OSM → lấy vị trí node kề (≤ 150 m/bước), gắn `approx_position`. |

### Đặt tên vị trí (không dùng dịch vụ tra địa chỉ)

Đường giao = segment khác tên có chung node với tuyến trong `segments.csv`. Ưu tiên tên đường hơn tên hẻm.

1. Có đường giao trong 100 m → **Gần A / B**
2. Đường giao gần nhất ở hai phía (≤ 600 m) → **Đoạn giữa A và B**
3. Chỉ một phía (≤ 500 m) → **Cách A ~N m** (hẻm: **Cách đầu hẻm (A) ~N m**)
4. Không có → **Đoạn qua P. X**

## Chạy lại

```bash
npm run data:hotspots             # dùng cache toạ độ, không cần mạng
python scripts/build_hotspots.py --fetch   # bổ sung node thiếu qua Overpass
npm run build && npm run e2e:hotspots      # kiểm thử + chụp 10 ảnh
```

## File

| File | Vai trò |
|---|---|
| `scripts/build_hotspots.py` | Tiền xử lý (chỉ thư viện chuẩn, dùng lại hàm của `build_explorer.py`) |
| `public/data/hotspots.json` | Dữ liệu đã tính (~38 KB) |
| `data_cache/hotspots/osm_nodes.json` | Cache toạ độ node OSM |
| `src/hotspots/hotspotData.ts` | Tải + kiểm tra dữ liệu; lỗi/thiếu file → nút không xuất hiện |
| `src/hotspots/hotspotView.ts`, `hotspots.css` | Khối panel, đường mặt đất, nhãn |
| `src/main.ts` | Chỉ **thêm**: trạng thái `hotMode`, `enterHotspots/exitHotspots`, gọi thoát ở `select/selectExplorer/deselect`, móc E2E `hotspotMode/setHotspots/hotspotsLoaded` |
| `tests/unit/hotspots.test.ts`, `tests/data/test_build_hotspots.py`, `tests/e2e/hotspots.mjs` | Kiểm thử |

## Kiểm thử (23/12/2026)

- `npm run e2e:hotspots`: 45/45 (bật/tắt cả 10 tuyến, khôi phục lớp/chú giải/độ nâng, đổi tuyến/Tổng quan/Esc khi đang bật, mobile, không lỗi JS).
- E2E cũ `npm run e2e`: 53/53 — hành vi cũ không đổi.
- Unit: 64/64 (`vitest run --pool=threads`; trên Git Bash Windows cần `--pool=threads` vì đường dẫn có dấu). Python: 13/13.

## Giới hạn

- Số bản ghi theo vị trí lấy từ toàn bộ dữ liệu sạch; ở Trương Định, Lý Thường Kiệt, Nguyễn Kiệm, Tô Hiến Thành tổng này lớn hơn B6 (B6 có bước lọc riêng chưa tái tạo được). Số B6 trên panel giữ nguyên.
- Vị trí #1 của Lý Thường Kiệt nằm trên các segment tên "Đường Lý Thường Kiệt" chạy Đông–Tây, lệch 369 m khỏi tuyến tham chiếu — có thể là lỗi đặt tên trong nguồn (đoạn này nhiều khả năng là Tô Hiến Thành).
- Tên vị trí suy từ dữ liệu, không phải địa chỉ chính thức. Dữ liệu lịch sử 2020–2021.
