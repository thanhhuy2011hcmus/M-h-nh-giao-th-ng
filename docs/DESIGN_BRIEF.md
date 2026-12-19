# Design brief — Saigon Traffic Atlas (Vòng 0)

## So sánh hai hướng nghệ thuật

| | A. Editorial cartography tối giản | B. Cinematic urban atlas |
|---|---|---|
| Cảm giác | Trang atlas in, chữ ngà trên nền than, đường kẻ mảnh, số liệu là trọng tâm | Camera điện ảnh, ánh sáng, chiều sâu, chuyển cảnh mạnh |
| Điểm mạnh | Đáng tin, dễ đọc khi trình chiếu, hợp đồ án khoa học dữ liệu | Gây ấn tượng, làm rõ tính năng "đường nổi" |
| Rủi ro | Dễ khô, trông như bảng tĩnh | Dễ thành "game", glow tràn lan, che số liệu, giống template AI |

**Chọn:** A làm nền, mượn từ B đúng một khoảnh khắc: *bản đồ yên tĩnh, chỉ một thứ lên tiếng*. Ở trạng thái tổng quan mọi thứ phẳng và trầm; khi chọn một tuyến, chỉ tuyến đó sáng, nổi lên và camera nghiêng theo nó. Không có hiệu ứng chạy nền, không glow toàn màn hình.

## Design tokens (đã chỉnh sau khi xem render thật)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--bg` | `#0f161b` | nền trang + nền bản đồ |
| `--rail` | `#111a20` | cột xếp hạng |
| `--ink` / `--ink-2` | `#dde5e5` / `#b9c5c7` | chữ chính / phụ |
| `--muted` / `--faint` | `#899ba3` / `#5f7179` | nhãn, chú thích |
| `--rule` | `rgba(221,229,229,.09)` | đường phân cách mảnh thay cho card |
| Thang dữ liệu | `#e8b86a → #e88348 → #d8433a` | màu tuyến theo tỷ lệ, miền cố định 25–85% |
| Vết chiếu | `#c9d3d4` | đường mặt đất khi tuyến đang nổi |
| Nước / công viên / nhà | `#0b1f2a` / `#13211d` / `#141e25` | phủ lại style nền OpenFreeMap |

Palette gợi ý trong đề (#10171C…#D84B40) được giữ tinh thần. Hai thay đổi sau khi xem render: đầu thấp của thang màu chuyển sang hổ phách sáng hơn (`#e8b86a`) để 27,92% và 41,60% phân biệt rõ trên nền tối; vết chiếu đổi từ màu tuyến sang ngà để không lẫn với vật thể nổi.

**Chữ:** Be Vietnam Pro (Google Fonts) 400/500/600, fallback Inter → hệ thống. Số dùng `tabular-nums`. Không viết hoa toàn bộ, không tracking rộng; cỡ nhỏ nhất 11px, chỉ dùng cho chú thích phụ.

## Bố cục

- Desktop 16:9: cột xếp hạng đặc bên trái, rộng `clamp(300px, 24vw, 380px)`, bản đồ chiếm khoảng 76%. Panel chi tiết nổi ở góc phải trên, camera cộng padding phải bằng bề rộng panel nên tuyến không bị che.
- Thanh công cụ (Tổng quan, Toàn vùng, Trình chiếu) ở góc trái trên, chú giải ở góc trái dưới, điều khiển MapLibre ở phải.
- Mobile (≤ 760px): bản đồ toàn màn hình, xếp hạng là bottom sheet (44dvh, kéo lên 82dvh), panel chi tiết là sheet đặc chiếm 52dvh.
- Màn hình thấp (≤ 940px, ≤ 780px): ẩn dòng mô tả, rút phần phương pháp, cuối cùng ẩn dòng số đếm để vẫn đủ 10 dòng không cần cuộn. Số đếm vẫn có trong panel chi tiết.

## Ngôn ngữ chuyển động

| Chuyển động | Thời lượng | Easing |
|---|---|---|
| Camera bay tới tuyến | 1400 ms | ease-out cubic |
| Nâng tuyến (bắt đầu sau 260 ms, chồng với camera) | 950 ms | ease-out cubic |
| Hạ tuyến | 650 ms | ease-in-out cubic |
| Làm mờ 9 tuyến khác | 300 ms | ease-in-out |
| Panel chi tiết | 300 ms | opacity + dịch 6px |

`prefers-reduced-motion`: không fly, không lift; camera và tuyến chuyển tức thời, vẫn có vết chiếu và đường dẫn để đánh dấu vị trí.

## Tuyệt đối không

- Gradient tím–xanh, glassmorphism, emoji, badge trang trí, slogan marketing, card KPI thừa.
- Số liệu không có trong B6 (vận tốc trung bình, giờ cao điểm, số làn, lưu lượng…).
- Tô màu theo đoạn để trông như heatmap theo segment.
- Nhà, xe, đèn giao thông hay mạng đường giả, kể cả ở chế độ nền tối giản.
- Đồng hồ "live" hay bất kỳ ám chỉ real-time nào.
- Độ cao 3D mã hoá dữ liệu: độ nâng chỉ là hiệu ứng trình bày và được ghi rõ trong chú giải.
