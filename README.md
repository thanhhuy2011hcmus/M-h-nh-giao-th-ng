# Saigon Traffic Atlas

Bản đồ 3D tương tác về **10 tên đường có tỷ lệ bản ghi ùn tắc cao nhất** trong dữ liệu khảo sát giao thông TP.HCM 2020–2021 (biểu đồ B6 của đồ án). Bấm một tuyến trong bảng xếp hạng hoặc trên bản đồ: tuyến sáng lên, nổi khỏi mặt đất, camera bay tới và nghiêng theo tuyến; vết chiếu màu ngà giữ vị trí thật trên mặt đất.

![Tổng quan](docs/screenshots/01-overview-1920.png)
![3 Tháng 2 được chọn](docs/screenshots/02-selected-3-thang-2.png)

## Yêu cầu

- **Node.js ≥ 20.19** (Vite 7). Đã kiểm thử với Node 26.15.1.
- **Python ≥ 3.10** (chỉ thư viện chuẩn) cho script tải và kiểm định hình học.
- Trình duyệt hỗ trợ WebGL. Bản đồ nền và font cần Internet.

## Chạy

```bash
npm install
npm run dev          # http://localhost:5173/
```

Windows PowerShell và macOS/Linux dùng cùng lệnh.

| Việc | Lệnh |
|---|---|
| Kiểm định dữ liệu | `python scripts/validate_data.py` (hoặc `npm run validate:data`) |
| Unit test | `npm test` |
| Kiểm tra kiểu | `npm run typecheck` |
| Build | `npm run build` → `dist/` |
| E2E + ảnh chụp | `npx playwright install chromium` (một lần), rồi `npm run build && npm run e2e` |

### Mở bản build

`dist/` **không chạy được bằng cách mở file trực tiếp** (`file://`), vì trình duyệt chặn `fetch` dữ liệu JSON. Cần một server tĩnh:

```bash
npm run preview                         # http://localhost:4173/
# hoặc không cần Node:
python -m http.server 8080 -d dist      # http://localhost:8080/
```

Deploy tĩnh (GitHub Pages, Netlify…): chép nguyên thư mục `dist/`. `base: './'` nên chạy được dưới đường dẫn con.

### Đổi bản đồ nền

Mặc định dùng style `dark` của [OpenFreeMap](https://openfreemap.org) (miễn phí, không cần API key), được phủ lại màu lúc chạy. Có thể đặt style MapLibre công khai khác trong `.env` (xem `.env.example`):

```
VITE_MAP_STYLE_URL=https://example.org/style.json
```

Không đặt token bí mật vào biến `VITE_*` vì chúng được nhúng vào bản build.

## Cập nhật hình học

```bash
python scripts/fetch_roads.py            # dùng cache trong data_cache/osm/, chỉ gọi mạng khi thiếu
python scripts/fetch_roads.py --refresh  # tải lại từ Overpass (tuần tự, có retry/backoff)
python scripts/fetch_roads.py --offline  # chỉ dùng cache
python scripts/validate_data.py
```

Kết luận kiểm định thủ công nằm ở `scripts/gis_audit.json`. Phương pháp và kết quả từng tuyến: [docs/GEOMETRY_VALIDATION.md](docs/GEOMETRY_VALIDATION.md).

## Hai loại dữ liệu, không trộn lẫn

| | Thống kê B6 | Hình học tham chiếu |
|---|---|---|
| File | `public/data/traffic_statistics.json` | `public/data/roads.geojson`, `road_geometry_report.json` |
| Nguồn | Biểu đồ B6 của đồ án, 82.158 bản ghi sạch (toàn bộ dữ liệu), 2020–2021 | OpenStreetMap contributors (ODbL), qua Overpass, truy xuất 19/12/2026 |
| Ý nghĩa | Bản ghi ùn tắc khi `velocity < 5 km/h`; tỷ lệ = ùn tắc / tổng bản ghi của tên đường; chỉ tên có ≥ 500 bản ghi | Vị trí tham chiếu theo **tên** đường; không phải phạm vi đo, không phải segment_id |

Giới hạn: đây là tỷ lệ **bản ghi**, không phải tỷ lệ thời gian ùn tắc; chưa đối chiếu vị trí từng bản ghi; dữ liệu lịch sử, không phải real-time; không phải xếp hạng toàn thành phố. Màu là một màu duy nhất cho mỗi tuyến, không thể hiện phân bố theo vị trí. Độ nâng 3D chỉ là hiệu ứng trình bày.

## Trạng thái hình học 10 tuyến

| # | Tên | Tỷ lệ (B6) | Hình học |
|---:|---|---:|---|
| 1 | Trương Định | 83,43% | verified_reference |
| 2 | Nguyễn Thị Minh Khai | 82,48% | verified_reference |
| 3 | Lý Thường Kiệt | 65,47% | verified_reference |
| 4 | Nguyễn Đình Chiểu | 56,01% | verified_reference |
| 5 | Hẻm 373 Lý Thường Kiệt | 47,53% | verified_reference (4 way tên chính xác, nối vào Lý Thường Kiệt) |
| 6 | Nguyễn Kiệm | 41,60% | verified_reference |
| 7 | Võ Văn Kiệt | 40,19% | verified_reference |
| 8 | 3 Tháng 2 | 33,62% | verified_reference |
| 9 | Quốc Lộ 1 | 27,99% | **ambiguous_reference**: OSM hiện dùng tên mới với `ref=QL.1`; chỉ là phạm vi tham chiếu |
| 10 | Tô Hiến Thành | 27,92% | verified_reference |

`verified_reference` = đã kiểm tra tuyến tham chiếu trên OSM. Nó **không** có nghĩa là đã khớp với segment gốc của bộ dữ liệu (dự án chưa có dữ liệu đó).

## Cấu trúc

```
src/main.ts                 điều phối trạng thái, chọn/bỏ chọn, picking
src/data.ts                 tải + kiểm tra + hợp nhất dữ liệu
src/map/createMap.ts        MapLibre, phủ màu nền, chế độ nền tối giản, lớp đường mặt đất
src/map/roadLayer3D.ts      custom layer Three.js (dải đường nổi, quầng sáng, đường dẫn)
src/map/roadGeometry.ts     hình học thuần: hệ mét cục bộ, ribbon, PCA, bearing
src/map/cameraController.ts tính góc nhìn theo hình dạng tuyến
src/map/animationController.ts  một vòng rAF, tween có retarget
src/ui/*                    bảng xếp hạng, panel chi tiết, chú giải, trình chiếu
scripts/                    tải OSM, kiểm định dữ liệu
tests/unit, tests/e2e       Vitest, Playwright
docs/                       design brief, prompt tự review, kiểm định hình học, báo cáo test, ảnh chụp
```

Phím tắt: ↑/↓ di chuyển trong danh sách, Enter chọn, Esc về tổng quan. `window.__atlas` là hook chỉ dùng cho E2E (đọc trạng thái, chọn/reset); nó không gửi dữ liệu ra ngoài.

## Ghi công

Hình học tuyến © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Bản đồ nền © OpenFreeMap, OpenMapTiles, dữ liệu OpenStreetMap. Thư viện: MapLibre GL JS 5.24.2, Three.js 0.187.0, Vite 7.3.8. Font Be Vietnam Pro (Google Fonts, SIL OFL).
