# Báo cáo kiểm thử

Chạy ngày 19/12/2026 trên Windows 11, Node 26.15.1 (bản portable), Python 3.14.8, Chromium của Playwright 1.65.2. Chromium chạy headless với WebGL qua **SwiftShader** (render bằng CPU), nên kết quả kiểm chứng chức năng và bố cục, **không** đo hiệu năng GPU.

## Tóm tắt

| Bước | Lệnh | Kết quả |
|---|---|---|
| Kiểm tra kiểu TypeScript | `npm run typecheck` | Đạt (0 lỗi) |
| Unit test (Vitest) | `npm test` | **22/22** đạt |
| Kiểm định dữ liệu (Python) | `npm run validate:data` | **242/242** kiểm tra đạt, 0 cảnh báo; 10/10 tuyến có hình học |
| Build production | `npm run build` | Đạt; `dist/` 2,1 MB gồm dữ liệu (JS+CSS gzip ≈ 440 kB) |
| E2E (Playwright) | `npm run e2e` | **32/32** đạt; kết quả máy đọc ở `tests/e2e/output/results.json` |

## Đối chiếu tỷ lệ B6

Tỷ lệ tính lại từ số đếm, làm tròn 2 chữ số, khớp hoàn toàn tỷ lệ hiển thị của B6 (Δ = 0,00 ở cả 10 tuyến):

| # | Tên đường | Tính lại | B6 |
|---:|---|---:|---:|
| 1 | Trương Định | 83,4263% | 83,43% |
| 2 | Nguyễn Thị Minh Khai | 82,4759% | 82,48% |
| 3 | Lý Thường Kiệt | 65,4662% | 65,47% |
| 4 | Nguyễn Đình Chiểu | 56,0127% | 56,01% |
| 5 | Hẻm 373 Lý Thường Kiệt | 47,5285% | 47,53% |
| 6 | Nguyễn Kiệm | 41,6000% | 41,60% |
| 7 | Võ Văn Kiệt | 40,1902% | 40,19% |
| 8 | 3 Tháng 2 | 33,6151% | 33,62% |
| 9 | Quốc Lộ 1 | 27,9926% | 27,99% |
| 10 | Tô Hiến Thành | 27,9241% | 27,92% |

## Kịch bản bắt buộc (E2E)

| # | Kịch bản | Kết quả | Chi tiết đo được |
|---|---|---|---|
| 1 | Mở trang: 10 dòng, đúng hạng/số liệu, bản đồ không trắng | Đạt | 10 dòng khớp B6; canvas WebGL có kích thước; đủ 10 dòng không cuộn ở 1080p |
| 2 | Chọn cả 10 tuyến | Đạt | Mỗi lần đúng 1 mesh nổi (lift = 1), panel đúng số liệu. Pitch 58° (QL1 46°), 9 bearing và 9 zoom khác nhau |
| 3 | Chọn trực tiếp trên bản đồ | Đạt | Click tại focus point chọn đúng 3 Tháng 2 và Lý Thường Kiệt |
| 4 | Đổi nhanh ≥ 3 tuyến khi đang animation rồi reset | Đạt | 4 tuyến cách nhau 140 ms → chỉ Nguyễn Kiệm nổi; reset → 0 mesh, panel ẩn, 0 dòng `aria-pressed` |
| 5 | 3 Tháng 2: hạng 8, 875/2.603, 33,62%; hạ xuống khớp vết | Đạt | Hạ về lift = 0 và mesh ẩn; đường mặt đất dùng cùng toạ độ |
| 6 | Hẻm 373 không bị thay bằng Lý Thường Kiệt; QL1 không lấy nhầm | Đạt | Click ở zoom 17 chọn đúng hẻm; 0 way chung với Lý Thường Kiệt; QL1 `ambiguous_reference`, bounds 106,590–106,798°E, 10,697–10,876°N |
| 7 | Overview, zoom/bearing/pitch, resize, fullscreen, bàn phím, mobile | Đạt | 1920×1080, 1440×900, 1280×720: không tràn ngang, bản đồ chiếm 76% bề ngang, panel không che tâm khung nhìn; 390×844: chạm chọn được; phím ↑/↓ + Enter + Esc; nút trình chiếu bật/tắt; reduced-motion chuyển tức thời |
| 8 | Mất mạng / thiếu hình học / JSON lỗi | Đạt | Chặn tile → cảnh báo + nền tối giản, tuyến local vẫn nổi; `roads.geojson` 404 → 10 tuyến đánh dấu "chưa có hình học", vẫn mở thống kê, 0 mesh; JSON thống kê hỏng → thông báo + nút "Thử lại", không hiện số |
| 9 | Attribution, ghi chú lịch sử, "tỷ lệ bản ghi ≠ tỷ lệ thời gian" | Đạt | Có attribution OSM; không có chữ live/real-time |
| 10 | Lỗi console, rò rỉ khi đổi tuyến lặp lại | Đạt | 0 lỗi console (desktop, mobile). 30 lần đổi tuyến: scene 10 nhóm, 20 geometry, 3 program trước và sau như nhau. JS heap 212,0 → 212,0 MB (chỉ tham khảo, một lần đo) |

## Ảnh chụp thật (`docs/screenshots/`)

`01-overview-1920.png`, `02-selected-3-thang-2.png`, `02-selected-quoc-lo-1.png`, `02-selected-vo-van-kiet.png`, `02-selected-hem-373-ly-thuong-kiet.png`, `02-selected-truong-dinh.png`, `03-region-view.png`, `04-1440x900-3-thang-2.png`, `04-1280x720-3-thang-2.png`, `05-mobile-overview.png`, `06-mobile-selected-3-thang-2.png`, `08-offline-fallback.png`, `09-missing-geometry.png`, `10-explode-nguyen-thi-minh-khai.png`.

## Chưa kiểm chứng

- **FPS trên GPU thật:** chưa đo. Mục tiêu 60 FPS không được tuyên bố là đã đạt.
- **Safari / Firefox / thiết bị iOS–Android thật:** chưa thử. Mobile chỉ được kiểm bằng giả lập viewport + touch của Chromium.
- **Mất ngữ cảnh WebGL thật:** có xử lý (thông báo + gắn lại layer) nhưng chưa có kịch bản tự động.
- **Fullscreen thật trên máy chiếu:** Chromium headless có vào fullscreen (đã ghi log sự kiện). Chưa thử trên phần cứng trình chiếu.
- **Lưu lượng mạng khi đứng yên lâu:** chưa đo.
