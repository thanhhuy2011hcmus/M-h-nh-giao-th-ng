# Prompt tự review và kết quả áp dụng

Các vòng dưới đây do **một agent** (Claude) thực hiện tuần tự, mỗi vòng theo một prompt vai trò riêng. **Không dùng subagent độc lập.** Mỗi vòng ghi: prompt nguyên văn, vấn đề phát hiện, file thay đổi, cách kiểm tra và kết quả thực tế. Ảnh chụp là ảnh thật từ Chromium headless (WebGL qua SwiftShader), lưu ở `docs/screenshots/`.

---

## Vòng 0 — Creative director

> Bạn là creative director của một nhóm thiết kế bản đồ biên tập. Đối tượng: hội đồng chấm đồ án khoa học dữ liệu, xem trên máy chiếu 16:9. So sánh ít nhất hai hướng nghệ thuật cho một bản đồ 3D về 10 tên đường có tỷ lệ bản ghi ùn tắc cao nhất (dữ liệu lịch sử 2020–2021). Chọn một hướng và nêu lý do theo tiêu chí: độ tin cậy, khả năng đọc số liệu từ xa, cảm giác "làm riêng" thay vì template. Xuất ra: design tokens (màu, chữ, khoảng cách), bố cục desktop/mobile, ngôn ngữ chuyển động có thời lượng cụ thể, và danh sách điều tuyệt đối không làm. Không chép lại đề bài; mọi lựa chọn phải có lý do.

- **Kết quả:** `docs/DESIGN_BRIEF.md`. Chọn editorial cartography với một khoảnh khắc điện ảnh duy nhất khi chọn tuyến.
- **Điều chỉnh sau khi render** (ở Vòng 3): đầu thấp thang màu sáng hơn; vết chiếu đổi sang màu ngà.

---

## Vòng 1 — GIS auditor khó tính

> Bạn là chuyên gia GIS phản biện. Với từng tuyến trong 10 tuyến, hãy chứng minh hình học là đúng tên, đúng khu vực, liên tục, không lấy nhầm đường trùng tên, không nối đoạn giả. Kiểm tra riêng: (a) Hẻm 373 Lý Thường Kiệt có thật sự là hẻm 373 nối vào Lý Thường Kiệt, không phải đường Lý Thường Kiệt hay hẻm nhánh 373/x; (b) Quốc Lộ 1 có đang lấy nhầm toàn tuyến, đường dẫn, đoạn đã có tên khác vào năm 2020–2021 không; (c) các cụm bị loại có lý do dựa trên vị trí không, hay chỉ vì "trông gọn hơn". Đọc phản hồi Overpass gốc, không đọc tóm tắt. Mỗi sửa đổi phải dựa trên bằng chứng (ID way, toạ độ, khoảng cách), không dựa trên thẩm mỹ. Kết thúc khi cả 10 tuyến có trạng thái kèm lý do.

| Phát hiện | Bằng chứng | Sửa | File |
|---|---|---|---|
| Võ Văn Kiệt: đoạn trunk 596 m bị loại oan | Cách cụm chính 257 m, ngắt bởi nút giao có nhánh `*_link` đã loại; tên và loại đường khớp | Ngưỡng cụm 250 → 400 m (vẫn loại các cụm trùng tên cách 2,6–12 km) | `scripts/fetch_roads.py` |
| QL1 trong OSM mang tên mới + `ref=QL.1` | Thống kê tag: 244 way "Đỗ Mười", 145 "Lê Đức Anh", 19 "Lê Khả Phiêu", 14 "Xa lộ Hà Nội"; không có `old_name` | Chọn theo `ref=QL.1`, loại Xa lộ Hà Nội (`exclude_names`), gắn `ambiguous_reference` qua `gis_audit.json` | `scripts/fetch_roads.py`, `scripts/gis_audit.json` |
| Truy vấn QL1 ban đầu khớp cả ref "1", "1A" | Rủi ro bắt nhầm đường tỉnh/huyện có ref số | Bỏ "1"/"1A" trần khỏi danh sách tên chấp nhận | `scripts/fetch_roads.py` |
| Hẻm 373 | 4 way tên chính xác; đầu hẻm chung nút với Lý Thường Kiệt (0,0 m); các "373/x" và "Hẻm 373 <đường khác>" bị loại | Không cần sửa; thêm kiểm tra tự động | `scripts/validate_data.py` |
| Lý Thường Kiệt / Nguyễn Đình Chiểu có cụm trùng tên | Cụm ở Hóc Môn (12,3 km), Gò Vấp (4,6 km), Phú Nhuận (2,6 km) | Loại có ghi `cluster_decisions` | `public/data/road_geometry_report.json` |
| Overpass trả 502/504 cho 2 tuyến | Log chạy lần 1 | Retry + cache hoạt động đúng; chạy lại lấy đủ 10 | — |

**Kiểm tra:** `python scripts/validate_data.py` → 242 kiểm tra đạt, 10/10 tuyến có hình học (9 verified_reference, 1 ambiguous_reference). Chi tiết ở `docs/GEOMETRY_VALIDATION.md`.

---

## Vòng 2 — Interaction / rendering engineer

> Bạn là kỹ sư WebGL kiểm tra một custom layer Three.js trong MapLibre GL JS 5.24. Bắt đầu với 3 Tháng 2 làm vertical slice, sau đó áp dụng cho mọi tuyến có hình học. Kiểm tra: (1) phép chiếu: mesh có khớp toạ độ với lớp đường MapLibre khi hạ về Z=0 không, trục x/y/z và handedness có đúng không; (2) camera: mọi tuyến có nằm trọn khung sau khi trừ panel không, pitch/bearing có khác nhau theo hình dạng không; (3) animation: đổi nhanh nhiều tuyến khi đang chạy có để lại mesh nổi hay loop chồng nhau không; (4) tài nguyên: đổi tuyến lặp lại có làm tăng geometry/program không; (5) resize, reduced-motion, mất mạng. Đọc định nghĩa kiểu trong node_modules thay vì đoán API. Sửa lỗi tìm được, kèm test tái hiện.

| Phát hiện | Cách phát hiện | Sửa | File |
|---|---|---|---|
| API custom layer 5.x là `render(gl, { defaultProjectionData })` | Đọc `maplibre-gl.d.ts` (dòng ~4945–5173) | Dùng `defaultProjectionData.mainMatrix` × ma trận cục bộ (translate + scale(s, −s, s)) | `src/map/roadLayer3D.ts` |
| Biểu thức `line-width` lồng `['zoom']` trong `['+']` → MapLibre từ chối layer | Ảnh chụp đầu tiên: không có đường mặt đất, thông báo lỗi | Đưa `zoom` lên `interpolate` cấp cao nhất, cộng feature-state vào từng stop | `src/map/createMap.ts` |
| Lỗi biểu thức bị hiểu nhầm là "mất bản đồ nền" → chuyển sang chế độ tối giản | Cùng ảnh chụp | Chỉ fallback khi style chưa từng tải hoặc lỗi mạng thật; lỗi khác ghi console | `src/map/createMap.ts` |
| PCA chỉ dùng trung điểm đoạn → sai trục với tuyến ít đỉnh | Unit test (đường Bắc–Nam một đoạn cho elongation 0,005) | Cộng mô-men bậc hai của đoạn thẳng (d·dᵀ/12) | `src/map/roadGeometry.ts` |
| "Mét" cục bộ là mét cầu Web Mercator, lệch ~0,7% so với geodesic | Unit test tỷ lệ | Ghi rõ trong code/tài liệu; đơn vị này chỉ dùng cho hiển thị; chiều dài báo cáo vẫn tính bằng Vincenty | `src/map/roadGeometry.ts`, `tests/unit/geometry.test.ts` |
| Nút trình chiếu: tranh chấp giữa `fullscreenchange` đến muộn và bật/tắt nhanh | E2E thất bại ngắt quãng; tái hiện bằng script log sự kiện | Dùng `wantOn` làm nguồn sự thật duy nhất, fallback CSS sau 500 ms | `src/ui/presentationMode.ts` |

**Kiểm tra (E2E):** chọn 10/10 tuyến → nổi đúng một mesh, 9 bearing và 9 zoom khác nhau, pitch 46–58°. Đổi nhanh 4 tuyến cách nhau 140 ms → chỉ tuyến cuối còn nổi. 30 lần đổi tuyến → scene 10 nhóm, 20 geometry, 3 program, không đổi. Reduced-motion → nâng tức thời, camera không bay.

---

## Vòng 3 — Art director độc lập

> Bạn là art director chưa từng thấy dự án. Mở website thật, chụp overview và các trạng thái chọn (3 Tháng 2, tuyến dài Quốc Lộ 1/Võ Văn Kiệt, tuyến nhỏ Hẻm 373), ở 1920×1080, 1440×900, 1280×720 và 390×844. Đánh giá bố cục, typography, tương phản, màu nền, chất liệu mesh, vết chiếu, glow, chú giải, khoảng trắng, mức rối. Nêu ít nhất năm điểm cần cải thiện, phân biệt LỖI và SỞ THÍCH. Sửa rồi chụp lại để so sánh. Chỉ đánh giá trên ảnh render, không đánh giá qua code.

| # | Loại | Vấn đề (trên ảnh) | Sửa |
|---|---|---|---|
| 1 | Lỗi | Đường băng sân bay Tân Sơn Nhất hiện thành hai vạch đen đậm, hút mắt | Phủ màu lớp `aeroway` về tông đường phụ |
| 2 | Lỗi | Nhãn trộn tiếng Anh ("NGUYEN TRAI STREET", "ALLEY 911…") | `text-field` = `coalesce(name:vi, name)` |
| 3 | Lỗi | Dòng #10 bị cắt ở 1080p; ở 1440×900 phải cuộn mới thấy | Gộp tên + tỷ lệ một dòng; nguồn chuyển vào `<details>`; media query theo chiều cao |
| 4 | Lỗi | Chế độ mất mạng: thông báo che con số tỷ lệ trong panel, chứa chuỗi kỹ thuật "AJAXError… (0)" | Chuyển thông báo sang trái dưới thanh công cụ; câu chữ thân thiện, chi tiết ghi console |
| 5 | Lỗi | Mobile: sheet chi tiết bán trong suốt để lộ chữ bảng xếp hạng phía sau | Nền đặc trên mobile |
| 6 | Sở thích → áp dụng | Vết mặt đất cùng màu với đường nổi nên khó đọc là "bóng chiếu" | Vết chiếu màu ngà khi tuyến nổi |
| 7 | Sở thích → áp dụng | Lưới kinh–vĩ độ ở chế độ tối giản gần như vô hình | Tăng tương phản lưới |

**Kiểm tra:** chụp lại toàn bộ bằng `npm run e2e`. Bổ sung kiểm tra tự động "đủ 10 dòng không cuộn" và "panel không che tâm khung nhìn" ở 1920×1080, 1440×900, 1280×720: đều đạt.

---

## Vòng 4 — Anti-template / human-crafted review

> Bạn là biên tập viên thiết kế, nhiệm vụ là tìm mọi dấu hiệu "giao diện AI đại trà": card bo góc lồng nhau, badge vô nghĩa, heading marketing, gradient trang trí, icon không chức năng, copy dài lặp ý, neon. Với từng phần tử, hỏi: nó mang thông tin gì? Bỏ nó đi thì người xem có mất gì không? Đánh giá nhịp điệu khoảng trắng, căn lề chữ, thứ bậc thị giác và câu chuyện dữ liệu (người xem có hiểu "tỷ lệ bản ghi, không phải thời gian" trong 10 giây không). Đề xuất loại bỏ cụ thể; không thêm trang trí mới.

- Không có gradient trang trí; gradient duy nhất là thang màu chú giải, có chức năng. Không emoji, không badge. Mọi icon đều đi kèm nhãn chữ.
- Danh sách xếp hạng dùng đường kẻ mảnh và thanh tỷ lệ 2px, không dùng card.
- **Loại bỏ:** chế độ "Tách hình học" cho Võ Văn Kiệt (67 polyline) và Quốc Lộ 1 (144), vì tách 67–144 lớp chỉ tạo nhiễu, không có giá trị đọc. Chỉ giữ cho tuyến ≤ 12 thành phần (`src/ui/roadDetail.ts`). Ảnh `10-explode-nguyen-thi-minh-khai.png` cho thấy chế độ này có ích ở Nguyễn Thị Minh Khai: hiện rõ các nhánh tách làn thật của OSM.
- **Rút gọn copy** khối phương pháp từ 4 đoạn xuống 2 đoạn và một mục "Nguồn dữ liệu" thu gọn. Câu "Tỷ lệ bản ghi, không phải tỷ lệ thời gian ùn tắc" luôn hiển thị.
- **Giữ:** tên "Saigon Traffic Atlas" theo gợi ý đề bài, kèm dòng mô tả tiếng Việt.
- **Còn lại (sở thích, không sửa):** bo góc 6px nhất quán cho thanh công cụ, chú giải và panel. Mức này đủ nhẹ để không thành "card UI".

---

## Vòng 5 — Red-team như người chấm đồ án

> Bạn là giám khảo khó tính, cố tìm: số liệu bịa hoặc suy diễn, nguồn không rõ, tỷ lệ sai, thiếu attribution, đường sai vị trí, tính năng quảng cáo mà không chạy, tuyên bố "verified" quá mức, tuyên bố hiệu năng chưa đo. Chạy build, unit test, kiểm định dữ liệu, E2E; xem console. Thử chạy trên máy khác (đường dẫn base, server tĩnh). Mỗi phát hiện: sửa hoặc ghi vào giới hạn. Kết thúc khi mọi kiểm tra tự động đạt và mọi giới hạn đã được ghi.

| Câu hỏi của giám khảo | Trả lời / bằng chứng |
|---|---|
| Có số nào không có trong B6? | Không. UI chỉ hiện 4 giá trị B6/tuyến, số "không ùn tắc" (= tổng − ùn tắc), chiều dài hình học OSM (ghi rõ "không phải chiều dài khảo sát"). Unit + E2E so từng số với B6. |
| Tỷ lệ có bị làm tròn ngầm? | `validate_data.py` tính lại cả 10 tỷ lệ: Δ = 0,00 sau làm tròn 2 chữ số; không có chênh lệch. Có sẵn đường hiển thị chênh lệch nếu xuất hiện. |
| "Verified" có ngụ ý đã khớp segment gốc? | Không: định nghĩa ghi trong báo cáo hình học, panel và tài liệu; QL1 hạ xuống `ambiguous_reference`. |
| Attribution? | OSM (ODbL), OpenFreeMap/OpenMapTiles trong control attribution và trong khối nguồn; E2E kiểm tra. |
| 3D có mã hoá dữ liệu không? | Không; chú giải ghi "Độ nâng 3D chỉ là hiệu ứng trình bày". |
| Hiệu năng 60 FPS? | **Chưa đo trên GPU thật**; môi trường test dùng SwiftShader (CPU). Không tuyên bố FPS. |
| Có tải tile liên tục khi đứng yên? | Vòng animation chỉ chạy khi có tween; layer 3D chỉ vẽ khi có mesh hiển thị. Chưa đo network dài hạn. |
| Chạy trên máy khác? | `base: './'` nên chạy được dưới đường dẫn con; E2E chạy trên `vite preview` của bản build. Cần Node ≥ 20.19 (xem README). |
| Lỗi console? | E2E: 0 lỗi console desktop và mobile. Cảnh báo sprite "wood-pattern" của style nền đã xử lý bằng `styleimagemissing`. |
| Hook `window.__atlas` ở production? | Có, chỉ đọc trạng thái và gọi các hành động công khai (chọn, reset) để phục vụ E2E; không gửi dữ liệu ra ngoài. Ghi trong README. |

**Kết quả cuối:** typecheck đạt; unit 22/22; kiểm định dữ liệu 242/242; build đạt; E2E 32/32. Chi tiết ở `docs/TEST_REPORT.md`.
