# Kiểm định hình học 10 tuyến (Vòng 1 — GIS audit)

Nguồn: OpenStreetMap contributors (ODbL), truy vấn qua Overpass API ngày **19/12/2026** (UTC). Ngày truy xuất **không phải** ngày đo giao thông. Hình học là bản OSM hiện hành và không đảm bảo trùng với địa lý năm 2020–2021.

## Phương pháp (scripts/fetch_roads.py)

1. **Truy vấn** từng tên, tuần tự, nghỉ 3 giây giữa các truy vấn. Timeout 120 giây, tối đa 4 lần thử với backoff 5/10/20/40 giây, đổi endpoint dự phòng. Lọc `way[highway]` theo `name`, `name:vi`, `alt_name`, `official_name` (riêng QL1 thêm `ref`) trong bbox tìm kiếm `10.70,106.55,10.90,106.80`. Lấy tag và geometry bằng `out tags geom`. Phản hồi gốc được cache ở `data_cache/osm/<road_id>.json`.
2. **So khớp tên chính xác** sau chuẩn hoá (NFC, chữ thường, gộp khoảng trắng, bỏ tiền tố "Đường"). Regex Overpass chỉ để tìm ứng viên rộng; quyết định chấp nhận dựa trên so khớp chính xác. Tên hiển thị của B6 không bị sửa.
3. **Loại highway không phù hợp:** `*_link` (đường dẫn, nhánh rẽ), `construction`, `footway`/`path`. `service` chỉ được chấp nhận cho hẻm.
4. **Gộp đoạn** khi hai đầu mút trùng nhau ≤ 1 m và nút đó có đúng 2 đầu mút, để giữ nguyên nút giao. Không bao giờ nối hai đầu rời bằng đoạn thẳng giả. Kết quả lưu dạng MultiLineString.
5. **Phân cụm** các polyline cách nhau ≤ 400 m (chỉ để chọn cụm, không nối hình học). Cụm lớn nhất là cụm chính. Cụm phụ ≥ 25% chiều dài cụm chính được giữ và gắn cờ cần kiểm định; cụm nhỏ hơn và xa thì bị loại như đường trùng tên ở khu khác. Mọi quyết định được ghi vào `cluster_decisions`.
6. **Giản lược hiển thị:** Douglas–Peucker 2 m trong hệ mét cục bộ, giữ hai đầu mỗi polyline. Hình học gốc chưa giản lược lưu tại `data_cache/osm/roads_raw.geojson`.
7. **Chiều dài tham chiếu:** geodesic WGS84 (Vincenty) trên hình học gốc. Đây là chiều dài hình học OSM, không phải chiều dài được khảo sát.
8. **Focus point:** trọng tâm theo chiều dài rồi chiếu lên điểm gần nhất *trên* tuyến, tránh centroid rơi ra ngoài đường cong. `validate_data.py` kiểm tra điểm này lệch < 15 m so với hình học hiển thị.

## Kết quả từng tuyến

| # | Tên B6 | Trạng thái | Way OSM | Chiều dài tham chiếu | Polyline | Ghi chú kiểm định |
|---:|---|---|---:|---:|---:|---|
| 1 | Trương Định | verified_reference | 11 | 2,3 km | 1 | Liền mạch, Q.3. |
| 2 | Nguyễn Thị Minh Khai | verified_reference | 45 | 5,4 km | 8 | Đường một chiều/đôi tách làn (8 polyline là các nhánh song song thật, thấy rõ ở chế độ Tách hình học). Loại 1 `primary_link`. |
| 3 | Lý Thường Kiệt | verified_reference | 34 | 7,7 km | 7 | Loại 2 cụm trùng tên ở khu khác: ~1,0 km gần 10.887,106.589 (Hóc Môn, cách 12,3 km) và ~0,5 km gần 10.824,106.684 (Gò Vấp, cách 4,6 km). |
| 4 | Nguyễn Đình Chiểu | verified_reference | 25 | 4,0 km | 3 | Loại 1 cụm 407 m gần 10.804,106.681, cách 2,6 km (đường cùng tên khác). |
| 5 | Hẻm 373 Lý Thường Kiệt | verified_reference | 4 | 0,64 km | 1 | Có 4 way mang đúng tên "Hẻm 373 Lý Thường Kiệt". Đầu hẻm **dùng chung nút** với way Lý Thường Kiệt (khoảng cách 0,0 m). Các hẻm nhánh "373/1", "373/152"… và các "Hẻm 373" của đường khác (Nguyễn Trãi, Âu Cơ…) đều bị loại. Không dùng chung way nào với Lý Thường Kiệt. |
| 6 | Nguyễn Kiệm | verified_reference | 20 | 3,7 km | 8 | Phú Nhuận–Gò Vấp, nhiều đoạn tách làn. |
| 7 | Võ Văn Kiệt | verified_reference | 293 | 52,0 km | 67 | Đại lộ nhiều làn có đường song hành cùng tên ở hai bên nên tổng chiều dài các way lớn hơn nhiều chiều dài trục đường. Ban đầu một đoạn trunk 596 m cách cụm chính 257 m (bị ngắt bởi nút giao mà các nhánh `*_link` đã bị loại) bị loại sai ở ngưỡng 250 m. Đã sửa ngưỡng lên 400 m dựa trên bằng chứng này. Loại 5 way `construction` và 11 way `*_link`. |
| 8 | 3 Tháng 2 | verified_reference | 81 | 10,6 km | 8 | Khớp các biến thể "3 Tháng 2", "Đường 3/2", "Ba Tháng Hai". Không có đường trùng tên ngoài Q.10/Q.11 trong vùng. |
| 9 | Quốc Lộ 1 | **ambiguous_reference** | 533 | 149,5 km | 144 | Xem mục riêng bên dưới. |
| 10 | Tô Hiến Thành | verified_reference | 9 | 2,2 km | 4 | Q.10. |

`verified_reference` nghĩa là đã kiểm tra được tuyến tham chiếu trên OSM (tên, vị trí, tính liên tục). Nó **không** có nghĩa là đã đối chiếu với segment_id gốc của bộ dữ liệu, vì dự án chưa có segment gốc.

## Quốc Lộ 1: vì sao là `ambiguous_reference`

- Trong OSM hiện tại, các đoạn quốc lộ 1 trong vùng khảo sát hầu như không còn mang tên "Quốc lộ 1". Chúng mang tên đường mới — **Lê Đức Anh** (Bình Tân, An Lạc → An Sương), **Đỗ Mười** (Q.12/Thủ Đức, An Sương → Trạm 2), **Lê Khả Phiêu** (Bình Chánh, phía nam An Lạc) — cùng thẻ `ref=QL.1`. Chỉ còn 2 way nhỏ mang tên "Quốc lộ 1"/"Quốc Lộ 1".
- OSM không có thẻ `old_name` để đối chiếu với tên năm 2020–2021. Theo hiểu biết của người thực hiện, các tên này được đặt sau giai đoạn dữ liệu. Điểm này **chưa được kiểm chứng bằng văn bản** (cần đối chiếu nghị quyết đặt tên đường của HĐND TP.HCM).
- Quyết định: chọn hình học theo `ref=QL.1` (trunk, không gồm nhánh rẽ) và **loại Xa lộ Hà Nội**, vì đoạn này đã có tên riêng trong 2020–2021 nên bản ghi của nó sẽ thuộc tên khác.
- Chưa có segment gốc nên không biết 543 bản ghi B6 nằm ở đoạn nào của tuyến dài hàng chục km này (149,5 km là tổng chiều dài các way, cộng dồn cả hai chiều, làn song hành và cầu vượt, nên không phải chiều dài trục đường). Giao diện ghi rõ "phạm vi tham chiếu", không gọi là phạm vi đo.
- Góc nhìn tổng quan không bao trọn QL1 để 9 tuyến nội đô không bị thu nhỏ. Có ghi chú trên bản đồ và nút "Toàn vùng" để xem hết.

## Giới hạn còn lại

- Không có dữ liệu segment gốc, nên mọi hình học chỉ là *tham chiếu theo tên*. Một tên đường có thể chỉ được khảo sát trên một phần tuyến.
- OSM là bản hiện hành (2026); đoạn mới mở rộng sau 2021 có thể đã được tính vào.
- Bbox tìm kiếm là hình chữ nhật xấp xỉ vùng khảo sát, không phải ranh giới hành chính.
- Không có nguồn địa lý độc lập thứ hai để kiểm tra chéo Hẻm 373. Bằng chứng hiện có là tên OSM khớp chính xác cộng với nút chung với Lý Thường Kiệt.
