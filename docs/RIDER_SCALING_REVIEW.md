# Phản biện kỹ thuật: nhân vật xe máy biến mất / quá nhỏ trên một số tuyến

## Prompt tự tạo (vai trò: kỹ sư 3D phản biện)

> Bạn là kỹ sư WebGL/MapLibre phản biện. Hiện tượng: nhân vật hiển thị đẹp trên Trương Định nhưng gần như vô hình trên
> Hòa Bình và vài tuyến khác, chỉ hiện khi đổi zoom. Đừng đoán: đo trên dữ liệu thật, cùng bản build production, các
> đại lượng: độ dài hành trình, số thành phần hình học, zoom/pitch của camera, scale thế giới của mô hình, vị trí trên
> màn hình, cờ visible, frustum culling, độ cao z so với mặt đường nổi. Loại trừ lần lượt: scale, vị trí khởi tạo,
> visibility, culling, clipping/depth, phép chiếu. Sửa tận gốc bằng một cơ chế thống nhất cho mọi tuyến (không
> hard-code tên đường), không tắt depth test, không đổi camera. Kết thúc khi mọi tuyến kiểm thử có cùng kích thước
> chiếu với Trương Định ở góc nhìn mặc định và nằm trong giới hạn khi zoom/xoay/đổi cỡ cửa sổ.

## Đo trước khi sửa (bản build production, 1920×1080)

| Tuyến | Hành trình | Thành phần | Zoom | Chiều cao xe |
|---|---:|---:|---:|---:|
| Trương Định | 2.312 m | 1 | 15,07 | 89,4 m |
| Hòa Bình-1 | 185 m | 9 | 15,62 | 7,4 m |
| Hòa Bình-2 | 65 m | 1 | 17,20 | 3,0 m |

Loại trừ: `visible = true`, xe nằm trong khung nhìn, `frustumCulled = false` trên mọi mesh, z = mặt trên dải nổi.
**Nguyên nhân:** giới hạn `riderMaxHeightM = max(3 m, 4% × độ dài hành trình)` (đặt cho hẻm) ép xe trên tuyến
ngắn/phân mảnh xuống vài mét, trong khi camera ở zoom đó cần ~20–30 m để thấy được — xe chỉ còn vài pixel; zoom vào
làm mét/pixel giảm nên xe "hiện ra".

## Sửa

- Bỏ giới hạn theo độ dài tuyến (`riderController.ts`, `roadLayer3D.ts`).
- **Adaptive screen-space scaling** (`roadLayer3D.ts`): mỗi khung hình, chiếu 8 đỉnh hộp bao mô hình qua chính ma trận
  camera của MapLibre (đã gồm zoom, pitch, bearing, khoảng cách, phối cảnh), lấy cạnh lớn nhất của hình chiếu, rồi chỉnh
  scale đều 3 trục để bằng kích thước chuẩn; thêm một bước hiệu chỉnh cho phần phi tuyến của phối cảnh.
- Kích thước chuẩn **45,6 px** = kích thước chiếu đo được của xe trên Trương Định ở góc nhìn mặc định (bản cũ).
- Theo zoom của người dùng: × 2^(Δzoom × 0,35), giới hạn trong [0,6; 1,6] × chuẩn (27,4–73,0 px) — liên tục nên mượt.
- Gốc mô hình là điểm tiếp xúc bánh → bánh luôn nằm trên mặt đường nổi ở mọi scale. Không đổi mô hình, camera, nâng
  đường, thời lượng 30 s hay hành trình (không nối đoạn rời).

## Kết quả kiểm thử (27 tuyến: 7 chi tiết + 20 tuyến xanh ngẫu nhiên)

| Tuyến | Mặc định | Zoom +1,5 | Zoom −2 | Xoay 60° | 1280×720 | Bước zoom 0,05 |
|---|---:|---:|---:|---:|---:|---:|
| Trương Định | 45,6 px (90 m) | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |
| Hòa Bình-1 (9 đoạn rời) | 45,6 px | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |
| Hòa Bình-2 (65 m) | 45,6 px | 62,5* | 27,4 | 43,4 | 43,4 | ≤ 1,22% |
| Hẻm 373 (ngắn) | 45,6 px | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |
| Quốc Lộ 1 (dài) | 45,6 px | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |
| Võ Văn Kiệt (nhiều đoạn) | 45,6 px | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |
| 3 Tháng 2 | 45,6 px | 65,6 | 28,1 | 45,6 | 45,6 | ≤ 1,22% |

\* zoom bị chặn bởi giới hạn zoom tối đa sẵn có của bản đồ (18,5). 20 tuyến xanh ngẫu nhiên: cả 20 hiển thị 45,6 px ở
góc nhìn mặc định, nằm trong khung nhìn. 27/27 đạt.
