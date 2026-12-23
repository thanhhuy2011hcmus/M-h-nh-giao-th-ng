# Quyết định đã tự chọn — tính năng "Xem điểm nghẽn thường xuyên"

Những chỗ cần chọn mà chưa được dặn trước; mỗi mục ghi lựa chọn + lý do + cách đổi nếu muốn khác.

| # | Vấn đề | Đã chọn | Lý do | Muốn đổi |
|---|---|---|---|---|
| 1 | Thế nào là "thường xuyên" | Ùn tắc ở **≥ 3 ngày khác nhau** | Nhiều bản ghi trong 1 ngày thường là 1 sự cố (VD QL1: 74 bản ghi trong 1 ngày). 3 ngày loại được sự cố đơn lẻ mà vẫn giữ được điểm cho 9/10 tuyến | `PARAMS["frequent_min_days"]` trong `scripts/build_hotspots.py` |
| 2 | Số điểm tối đa mỗi tuyến | **5** | Lý Thường Kiệt có 11 vị trí đạt ngưỡng; >5 làm bản đồ và panel rối. Panel ghi "còn N vị trí khác" | `max_shown_per_road` |
| 3 | Gom vị trí / độ dài đoạn hiển thị | Gom 300 m; đoạn ~300 m | Đoạn gốc 7–50 m không nhìn thấy được; 300 m đủ rõ mà không chồng nhau | `cluster_merge_m`, `stretch_radius_m` |
| 4 | Tuyến không có điểm thường xuyên (Võ Văn Kiệt) | Hiện điểm kẹt nặng nhất, dải màu nhạt; **nhãn trên bản đồ chỉ có tên** (theo yêu cầu); panel ghi "Kẹt lớn 1 lần · 27/11/2020, 18:12–20:57" | Không để bản đồ trống, nhưng không gọi là "thường xuyên" | `mode = single_event` trong script |
| 5 | Số bản ghi lệch B6 ở 4 tuyến | Dùng toàn bộ dữ liệu sạch (quy tắc `build_explorer.py`); **số B6 trên panel giữ nguyên** | Không tái tạo được bước lọc riêng của B6; không được sửa số liệu cũ | — |
| 6 | "Đường Lý Thường Kiệt" (Đông–Tây, có thể là Tô Hiến Thành) | Giữ trong Lý Thường Kiệt, ghi chú ở `docs/HOTSPOTS.md` | Cùng cách gộp tên như B6; tự sửa tên nguồn là thay đổi dữ liệu gốc | Cần nhóm kiểm tra lại nguồn |
| 7 | Node không có toạ độ trong OSM lịch sử (~290) | Lấy vị trí node kề, gắn `approx_position` | Không mất 649 bản ghi ùn tắc của 3 Tháng 2 | — |
| 8 | Khi bật chế độ, các lớp khác | Ẩn cả lớp tuyến ngoài top 10 và "Phạm vi khảo sát"; nút "Toàn vùng" vẫn dùng được | Đúng yêu cầu "chỉ còn những điểm nghẽn hiện lên"; tắt → khôi phục đúng trạng thái trước | — |
| 9 | Tên vị trí | Suy từ đường giao chung node trong `segments.csv`; ưu tiên tên đường hơn hẻm | Không gửi dữ liệu ra dịch vụ địa chỉ bên ngoài, chạy offline được | — |
| 10 | Cache toạ độ node | Lưu ở `data_cache/hotspots/` (không nằm trong `.gitignore`, ~160 KB) | Build lại không cần mạng | `--fetch` để cập nhật |
| 11 | Sửa file cũ | Chỉ **thêm** vào `src/main.ts` (khoảng 100 dòng) và 2 lệnh trong `package.json`; `dist/` được build lại. Không sửa `RoadDetail`, CSS cũ, dữ liệu cũ, README | Yêu cầu "không sửa cái cũ"; E2E cũ 53/53 vẫn đạt | — |
| 12 | README | **Không sửa** — 2 ảnh nhúng (01-overview, 02-selected-3-thang-2) đang hỏng vì đã xoá theo yêu cầu | Sửa README là sửa file cũ | Thay link ảnh bằng `docs/screenshots/diem-nghen-*.png` nếu muốn |
| 13 | Chạy E2E cũ | `npm run e2e` sẽ chụp lại ảnh 01–16 vào `docs/screenshots/`; tao đã xoá lại sau khi chạy để thư mục chỉ còn 10 ảnh điểm nghẽn | Theo yêu cầu dọn thư mục | — |
