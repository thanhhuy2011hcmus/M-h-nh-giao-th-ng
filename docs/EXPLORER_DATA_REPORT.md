# Báo cáo dữ liệu lớp Road Explorer

Sinh tự động bởi `scripts/build_explorer.py` lúc 2026-12-19T11:38:19+00:00. Chỉ chứa số liệu tổng hợp; log chi tiết theo đường/đoạn nằm ở `data_cache/explorer/` (local, không đưa lên Git).

## Đầu vào (chỉ đọc, hash không đổi)

| File | Byte | SHA-256 |
|---|---:|---|
| segments.csv | 10,372,121 | `b5a3b02beef12f02ee3922deb6b7ecb4d761d1ca408b8c6051a0f3ee4c314602` |
| segment_status.csv | 3,670,322 | `c558b79582d59e742a81660eee1db11ba43c6a4eb1dc3b5d5697f4c30167094e` |

`segments.csv`: 84,633 đoạn (có `s_node_id`, `e_node_id`, `street_id` là ID OSM; không có toạ độ). `segment_status.csv`: bản ghi vận tốc (`segment_id`, `updated_at`, `velocity`).

## Làm sạch (theo thứ tự áp dụng)

| Bước | Số dòng |
|---|---:|
| Đọc | 90,938 |
| Loại `_id` trùng | 0 |
| Loại velocity không parse được / NaN / Inf | 0 |
| Loại velocity âm | 0 |
| Loại segment_id không có trong segments (orphan) | 0 |
| Loại trùng khoá (segment_id, updated_at) | 0 |
| Loại v > 120 km/h (vi phạm miền giá trị) | 107 |
| **Hợp lệ** | **90,831** |
| — trong đó v = 0 (giữ, gắn cờ) | 448 |
| — trong đó v = 1 (giữ, gắn cờ) | 21,235 |

Cờ ngoại lai thống kê (MAD/IQR, KHÔNG loại): 4,358 bản ghi. Lý do loại v > 120: Loại v > 120 km/h: vượt tốc độ tối đa hợp pháp cao nhất tại Việt Nam (120 km/h, chỉ trên cao tốc); trong dữ liệu các giá trị này nằm chủ yếu trên đường tertiary/primary đô thị → coi là vi phạm miền giá trị (lỗi đo/ghi). Không dùng max_velocity để loại.

**Độ nhạy v ≤ 1 km/h** (không áp dụng, chỉ để minh bạch): trên 733 tuyến tương tác, nếu bỏ các bản ghi v ≤ 1 thì mean tăng trung vị 0.0 km/h; 41 tuyến tăng > 5 km/h; tối đa 51.5 km/h. Vì không có căn cứ xác nhận v = 1 là lỗi ghi nhận, các bản ghi này được giữ.

## Gán bản ghi cho tuyến

- Bản ghi của đoạn không có tên: 1 (không gán).
- Bản ghi thuộc tên trùng top 10 (để top 10 giữ ưu tiên, không tạo lớp xanh chồng): 22,296.
- NFC; thay 'Ð/ð' (U+00D0/U+00F0, chữ Eth) bằng 'Đ/đ' (U+0110/U+0111) — nguồn có tên 'Nguyễn Ðình Chiểu'; gộp khoảng trắng; không phân biệt hoa/thường; bỏ tiền tố 'Đường ' khi so khớp. Không gộp hẻm với đường chính; không gộp 'Quốc lộ 1A' với 'Quốc lộ 1'.
- Các đoạn cùng tên được nối theo node chung (s_node_id/e_node_id) và street_id; các cụm cách nhau > 300 m được tách thành tuyến riêng (đường trùng tên ở khu khác).
- Tên được tách thành nhiều tuyến do ở các khu vực khác nhau: 148 (ví dụ: Bùi Hữu Nghĩa, Bạch Đằng, Bến Hàm Tử, Bờ Bao Tân Thắng, Cao tốc TP. Hồ Chí Minh - Long Thành - Dầu Giây, Chu Văn An, Châu Văn Liêm, Cầu Bình Lợi).
- mean_velocity = Σ v_i / n_valid trên mọi bản ghi hợp lệ của các đoạn thuộc tuyến (trọng số bằng nhau theo bản ghi; không lấy trung bình các mean của đoạn).

## Hình học

OSM attic ngày 2020-10-18 (ngày tạo bảng segments): yêu cầu 1,809 way, nhận 1,652. Kiểm tra chiều dài: chấp nhận nếu |L_hình_học − length| ≤ max(5 m, 20% length).

| Kết quả theo đoạn | Số đoạn |
|---|---:|
| length_mismatch | 404 |
| missing_node | 1,241 |
| node_pair | 1,939 |
| way_subpath | 5,421 |

## Phủ tương tác

| | Số tuyến |
|---|---:|
| Tổng tuyến (sau tách cụm, ngoài top 10) | 930 |
| Tương tác được (có velocity hợp lệ + hình học) | 744 |
| Có velocity nhưng không có hình học hợp lệ | 186 |

Bản ghi hợp lệ trong các tuyến tương tác: 64,561; trong tuyến thiếu hình học: 3,973.

## Không tái tạo được B6 từ hai file này

Đếm theo `street_name` của chính hai file này không ra số liệu B6 (ví dụ 'Lý Thường Kiệt' có 4.660 bản ghi, 'Đường Lý Thường Kiệt' 6.726, trong khi B6 ghi 6.726/10.274; 'Trương Định' 1.298/1.506 so với B6 1.047/1.255). B6 có thể dùng phiên bản/quy tắc làm sạch khác. Theo yêu cầu, top 10 và B6 giữ nguyên, hai nhánh thống kê độc lập; lớp explorer không áp dụng ngưỡng 500 bản ghi.
