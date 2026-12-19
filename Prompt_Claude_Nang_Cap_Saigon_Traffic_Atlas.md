# MASTER PROMPT NÂNG CẤP SAIGON TRAFFIC ATLAS — RIDER 3D & ROAD EXPLORER

## 1. Vai trò, mục tiêu và nguyên tắc bất di bất dịch

Bạn là senior GIS/WebGL/Three.js/MapLibre engineer, data engineer và creative motion designer. Hãy trực tiếp triển khai hai tính năng bổ sung vào dự án Saigon Traffic Atlas hiện có trong workspace:

1. Nhân vật 3D dễ thương đi xe máy dọc chính tuyến đường đang được nâng lên, mất đúng 120 giây cho một lượt đi hết tuyến.
2. Mở rộng khả năng rê chuột và bấm chọn những tuyến đường có bản ghi trong bộ dữ liệu tôi sẽ đặt vào project. Các tuyến ngoài top 10 khi được chọn sẽ nổi lên màu xanh lá, tương tác tương tự top 10 nhưng panel thông tin chỉ có tên đường và vận tốc trung bình sau làm sạch.

**Đây là yêu cầu nâng cấp bổ sung, không phải redesign. Giao diện hiện tại đã được duyệt và rất tốt. Tuyệt đối không làm lại hoặc thay đổi bất kỳ chi tiết cũ nào không cần thiết cho đúng hai tính năng trên.**

- Giữ nguyên bố cục, kích thước và vị trí panel trái, panel phải, thanh điều khiển, legend, bản đồ nền, màu sắc, font, khoảng cách, đường viền, kích thước chữ, hiệu ứng nâng đường, bóng chiếu trắng, camera, mức độ nghiêng, zoom, chế độ trình chiếu, responsive, attribution, ghi chú dữ liệu và toàn bộ hành vi hiện có.
- Giữ nguyên danh sách top 10, thứ hạng, tỷ lệ, số đếm, ngưỡng ùn tắc dưới 5 km/h, logic phân tích và geometry hiện có. Những tuyến này giữ nguyên màu đỏ/cam/vàng hiện tại, không đổi thành xanh, kể cả khi xuất hiện trong data mới.
- Khi bấm top 10, panel phải vẫn giống hệt hiện tại, không thêm vận tốc trung bình, số liệu mới, đồng hồ, tiến trình hay nút điều khiển xe vào panel cũ.
- Khi chọn đường mới, chỉ tái sử dụng vị trí và phong cách panel phải với nội dung tối giản được yêu cầu ở mục 4.
- Không tự sửa số liệu cũ để “đồng bộ” với kết quả mới; hai nhánh thống kê độc lập.
- Không thêm menu, bảng xếp hạng thứ hai, tab, công tắc, popup, KPI, nút điều khiển hoặc thiết kế trang chủ khác. Không thay thế bản đồ, framework hay viết lại kiến trúc nếu dự án hiện tại đáp ứng được.
- Có thể bổ sung module, chức năng và CSS được scope riêng; chỉ chỉnh sửa điểm tích hợp cần thiết. Không reformat toàn project, không đổi phiên bản thư viện vô cớ.
- Website đang deploy trên Vercel từ nhánh main của repo M-h-nh-giao-th-ng. Sau nâng cấp phải tiếp tục build và deploy như cũ, không phụ thuộc localhost, Python server, cơ sở dữ liệu hay việc gọi Overpass trong lúc người dùng đang rê chuột.
- Không tự commit, push hoặc deploy đè lên bản đang hoạt động nếu tôi chưa yêu cầu. Chỉ chuẩn bị mã nguồn và kiểm thử; hướng dẫn tôi cập nhật sau.

Ảnh tham chiếu: hiện tại khi chọn Trương Định, tuyến đỏ được nâng khỏi bản đồ, có trace trắng ở mặt đất và panel bên phải. Xe phải nằm **trên chính đường đỏ nổi**, không chạy trên trace trắng hoặc đường nền bên dưới. Nếu file ảnh được cung cấp trong workspace, hãy đối chiếu với ảnh. Nếu không, tự chạy phiên bản hiện tại và lưu screenshot baseline để làm mốc.

## 2. Khảo sát và bảo vệ bản cũ trước khi sửa

1. Đọc package.json, README, vite.config, src, public/data, các module dựng bản đồ, geometry, custom layer Three.js, camera, animation, selection, detail panel và các test đang có. Xác định kiến trúc thực tế; tên file trong prompt chỉ là gợi ý.
2. Kiểm tra git status và ghi nhận những thay đổi đang có của tôi. Không reset, checkout đè, clean, stash hoặc xóa code của tôi.
3. Chạy bản cũ, build và test (nếu có), ghi nhận lỗi tồn tại từ trước. Chụp screenshot overview và selected Trương Định ở kích thước gần ảnh tham chiếu; thêm screenshot một tuyến dài, một tuyến nhỏ và mobile nếu có khả năng render.
4. Lập danh sách điểm tích hợp nhỏ nhất: rider theo selected road, layer hover/click đường mới, pipeline data ngoại tuyến, resolver selection, panel biến thể.
5. Ưu tiên làm rider hoạt động trên Trương Định trước, sau đó cho cả 10 tuyến. Tiếp theo tích hợp dữ liệu mới. Mỗi giai đoạn đều phải kiểm tra hồi quy trước khi qua giai đoạn sau.

## 3. Tính năng thứ nhất: một người đi xe máy 3D dễ thương

### 3.1. Thiết kế nhân vật

Tạo một tài sản 3D nguyên bản bằng Three.js geometry đơn giản hoặc mesh tự thiết kế, không sao chép nhân vật có bản quyền, không cần tải model trả phí. Phong cách miniature/chibi low-poly tinh tế, dễ thương nhưng phù hợp đồ án đại học và bản đồ chuyên nghiệp.

**MẪU NHÂN VẬT ĐÃ CHỐT: Yellow Scooter Rider.** Dùng ảnh tham chiếu do tôi gửi kèm (đặt tên gợi ý rider_reference.webp trong workspace). Thiết kế một mô hình 3D nguyên bản lấy cảm hứng từ mẫu này, thống nhất một phong cách và một bộ màu duy nhất trên toàn bộ các tuyến cũ lẫn mới. Không tự thay đổi màu áo hoặc màu xe theo màu tuyến đường.

- Nhân vật chibi đầu tròn lớn, thân nhỏ, mắt đen đơn giản, nụ cười nhẹ và má ửng hồng; mũ bảo hiểm retro màu vàng có hai sọc nâu dọc, viền nâu, kính bảo hộ trong với gọng xám bạc.
- Bộ đồ liền thân vàng ấm, găng tay trắng ngà, giày nâu; hai tay giữ tay lái, chân đặt trên sàn xe. Không đổi trang phục giữa các đường.
- Scooter cổ điển màu vàng bơ, thân bo tròn, mặt trước có đèn tròn viền bạc, hai gương bạc, yên nâu, lốp nâu đậm, mâm xám bạc và thùng hàng nâu hình hộp phía sau yên. Giữ rõ các đặc điểm nhận diện này, giản lược tiểu tiết để chạy mượt.
- Gợi ý palette cố định: vàng #F5C84C, vàng nhạt #FFE18A, nâu #765039, nâu đậm #483529, trắng ngà #F5F3EB, bạc #B8BEC3. Dùng màu nhất quán, không đổi theme theo đường.
- Tạo một asset 3D dùng lại, ưu tiên geometry bo tròn và chất liệu vinyl mờ kiểu đồ chơi sưu tầm, không dùng ảnh tham chiếu làm billboard 2D. Không phụ thuộc vào logo, nhãn hiệu hay nhân vật thương mại. Render riêng phiên bản model từ góc trước và góc 3/4 để kiểm tra chất lượng; nếu ảnh không có trong workspace, dùng mô tả này và báo thiếu ảnh thay vì tự chọn phong cách khác.
- Mỗi tuyến sử dụng cùng model, cùng tỉ lệ thiết kế và cùng bộ material; chỉ điều chỉnh kích thước trình diễn trong giới hạn cần thiết theo geometry/camera. Không tạo biến thể nhân vật ngẫu nhiên.
- Có thân xe bo nhẹ, yên, tay lái, hai bánh, đèn trước/sau, đầu/mũ, thân người, hai tay đặt trên tay lái và chân đặt trên xe. Silhouette phải đọc được là người đi xe máy ngay cả khi nhỏ.
- Không dùng emoji, ảnh 2D dán lên bản đồ, icon mũi tên, hình cầu đơn giản giả làm xe hoặc model Minecraft thô.
- Chất liệu matte kiểu vinyl, giữ palette vàng/nâu/trắng/bạc đã chốt để tương phản đường đỏ và xanh. Thêm điểm sáng và bóng tiếp xúc nhỏ để xe có chiều sâu, nhưng không chiếm ưu thế so với mô hình tuyến đường.
- Bánh quay nhẹ theo tiến độ di chuyển; tư thế người ổn định. Không có hành động nguy hiểm, đua xe, nhảy khỏi đường hoặc hiệu ứng khói.
- Kích thước mô hình là tỉ lệ trình diễn, không phải kích thước thực địa. Tinh chỉnh theo camera và độ rộng mesh, giữ xe đủ nhìn ở màn hình desktop mà không che tuyến. Có clamp kích thước nhất quán ở zoom khác nhau và giới hạn đối với hẻm nhỏ. Không làm xe to bằng một tòa nhà hoặc nhỏ đến mức không thấy.
- Không camera đuổi theo xe, không tự zoom thêm vì xe. Giữ camera hiện tại do tuyến được chọn và người dùng điều khiển.

### 3.2. Chuyển động và thời gian chính xác

Khi bấm chọn một tuyến có hình học hợp lệ, đợi hiệu ứng nâng tuyến hiện có đạt vị trí ổn định rồi cho một xe xuất hiện ở đầu tuyến. Xe đi liên tục, êm, dọc theo tâm mặt trên của ribbon/mesh nổi.

- Thời lượng chạy từ đầu tới cuối: **120 giây (2 phút)** cho mỗi tuyến, không phụ thuộc chiều dài địa lý.
- Sử dụng đồng hồ đơn điệu như performance.now() và tính tiến độ từ thời gian thực đang chạy, không dựa vào số frame hoặc số pixel trên màn hình.
- t = clamp(activeElapsedMs / 120000, 0, 1).
- Lấy vị trí theo độ dài cung tích lũy (arc-length parameterization): distance = t × tổng chiều dài path hợp lệ. Không nội suy đều chỉ số các vertex vì các đoạn có độ dài không bằng nhau.
- Hướng xe theo tangent dọc tuyến và làm mượt thay đổi yaw tại khúc cua. Giữ bánh tiếp xúc mặt trên đường và đúng trục local/world của custom layer, đúng Mercator projection và scale. Tránh xuyên đường, lơ lửng, tụt xuống trace dưới đất hoặc đi cắt qua giao lộ.
- Gắn rider vào cùng road group/transform hoặc dùng chung nguồn pose với mesh đang nâng; tuyệt đối không tính tọa độ screen-space riêng thiếu đồng bộ. Z của bánh phải bao gồm độ nâng hiện tại, độ dày của mesh và offset tiếp xúc đúng.
- Tại giây 0: đầu đường. Tại giây 60: khoảng nửa chiều dài. Tại giây 120: cuối đường. Cho xe dừng tại cuối ổn định, không tự nhảy ngược về đầu. Chọn lại tuyến sau khi bỏ chọn thì bắt đầu lượt mới. Không thêm nút replay.
- Nếu tab bị ẩn, ưu tiên tạm dừng theo visibilitychange, tiếp tục bằng active elapsed time khi quay lại (120 giây hoạt động thực tế); không tua xe đi xuyên tuyến khi tab được mở lại. Nếu hệ thống có reduced-motion, ưu tiên xe đứng yên và giữ hành vi accessibility cũ.
- 120 giây là **thời gian mô phỏng phục vụ trình chiếu, không phải thời gian di chuyển thực tế hoặc kết quả vận tốc từ data**. Không suy ra tốc độ giao thông từ chuyển động của xe, không hiển thị thông tin sai. Đặt ghi chú này trong tài liệu và có thể thêm tooltip ngắn vào chính đối tượng xe nếu cần, không thay lời chú giải/giao diện cũ.

### 3.3. Xử lý đường rời, nhiều nhánh hoặc hai chiều

Đọc geometry thật của từng tuyến trước khi lập traversal path. Không nối hai đoạn không tiếp giáp bằng đường thẳng giả. Không chọn đường song hành hoặc nhánh khác tên vì muốn xe chạy liên tục.

- Xây dựng path từ tâm của geometry thực sự đang được render; dùng graph đầu mút và topology khi cần. Chọn hành trình liên tục có căn cứ, ghi rõ các đoạn nào được đi qua, đường nào có nhiều nhánh và trường hợp không thể đi hết toàn bộ geometry trong một lượt liên tục.
- Đối với đường hai chiều, chọn một hành trình tham chiếu hợp lý nằm trên mesh. Không buộc xe chạy cả hai chiều chồng nhau.
- Nếu tuyến có nhiều cấu phần tách rời không thể liên kết liên tục bằng dữ liệu thật, ưu tiên path liên tục đã kiểm chứng; xe đi hết path tham chiếu đó trong 120 giây. Không tuyên bố đã đi qua toàn tuyến nếu chỉ có thể đi qua một thành phần; ghi hạn chế trong báo cáo.
- Tuyến chưa có geometry đáng tin cậy: không vẽ xe/path giả. Giữ nguyên handling thiếu geometry cũ.
- Hẻm 373 Lý Thường Kiệt và Quốc Lộ 1 cần kiểm tra riêng về kích thước, geometry và phạm vi.

### 3.4. Lifecycle và hiệu năng

Mỗi lần chỉ có một rider trên tuyến đang chọn, cả top 10 lẫn tuyến mới có geometry phù hợp. Hover đơn thuần không tạo xe.

Khi đổi tuyến, bỏ chọn, bấm Tổng quan/Toàn vùng theo hành vi cũ hoặc đóng panel, dừng controller cũ và ẩn rider ngay; tạo hoặc tái sử dụng rider đúng tuyến mới. Không để xe cũ lơ lửng hay chạy đồng thời. Không reset xe chỉ vì pan/zoom/resize. Nếu đang nâng/hạ giữa chừng, quản lý state race an toàn.

Tái sử dụng mesh, material và buffers; cập nhật transform thay vì rebuild mỗi frame; tích hợp với cơ chế repaint hiện tại của MapLibre custom layer. Khi xe đang di chuyển, trigger repaint hợp lý; khi kết thúc và không còn animation, ngừng repaint riêng của xe. Dispose tài nguyên, event listener và controller đúng lifecycle. Ưu tiên group model nhỏ và không thêm thư viện nặng chỉ cho một xe. Chạy được trên Vercel và trình duyệt laptop thông thường.

## 4. Tính năng thứ hai: tương tác với các tuyến đường có trong data

### 4.1. Dữ liệu và đối tượng hiển thị

Tôi sẽ đưa dữ liệu giao thông vào project. Hãy tự khảo sát file thực tế, không giả định schema. Tìm file CSV/Parquet/JSON hoặc cấu hình input được cung cấp. Nếu có segments.csv và segment_status.csv, đọc schema và xác minh khóa segment_id, quan hệ bản ghi vận tốc với đoạn đường, tên đường, tọa độ và timestamp thật sự có trong chúng.

- Dùng tên đường và geometry đúng từ dataset nếu có. Không tự tạo đường dựa trên danh sách OSM không có bản ghi.
- Chỉ những tuyến thực sự có bản ghi vận tốc lưu thông hợp lệ sau làm sạch mới có giá trị trung bình và được bật tương tác đầy đủ. Nếu tên có trong data nhưng không có velocity hợp lệ, ghi nhận trong report; không hiển thị giá trị 0 hoặc tự điền số. Không dựng geometry giả cho tuyến thiếu tọa độ xác thực.
- Không áp dụng ngưỡng tối thiểu 500 bản ghi của bảng top 10 cho toàn bộ mạng đường mới: đây là lớp khám phá đường có dữ liệu, không phải bảng xếp hạng. Giữ nguyên ngưỡng top 10 cũ.
- Chuẩn hóa tên Unicode NFC, khoảng trắng, hoa/thường, viết tắt theo quy tắc có căn cứ. Giữ tên hiển thị tiếng Việt có dấu. Không gộp hẻm với đường lớn, không gộp hai đường trùng tên ở khu vực khác nhau khi chưa xác minh.
- Nếu tên đường có nhiều cụm geometry khác nhau, sử dụng ID ổn định và thông tin vị trí để ghép đúng đường. Nếu nhóm theo tên chuẩn hóa giống methodology hiện tại, ghi rõ phạm vi và không gán số liệu cho một đường trùng tên không thuộc các segment nguồn.
- Top 10 có ưu tiên cao nhất trong resolver ID và selection. Dữ liệu mới trùng top 10 không tạo mesh xanh chồng lên mesh đỏ, không thay panel thống kê hiện tại, không nhân đôi hit box.

### 4.2. Hành vi hover, click và reset

- Trạng thái bình thường: toàn bộ mạng nền giữ nguyên như hiện tại. Các đường mới không được tô xanh sẵn (không tạo một mạng neon phủ kín bản đồ). Có thể dùng lớp hit-test trong suốt hoặc spatial index để nhận diện.
- Hover vào phần geometry của đường có dữ liệu: chỉ tuyến đang hover sáng xanh lá dịu, độ tương phản vừa đủ và con trỏ pointer. Khi rời chuột thì tắt highlight ngay. Hover không mở panel, không nâng đường, không bay camera, không tạo xe. Không highlight đường không có dữ liệu.
- Vẫn giữ highlight/hover cũ của top 10. Nếu một top 10 đang selected, không đổi màu đỏ/cam của nó chỉ vì cursor đi qua. Hover tuyến khác không tự bỏ selection.
- Click vào tuyến mới: tuyến được highlight xanh lá, dùng đúng animation nâng lên khỏi mặt đất, ground trace trắng và camera focus tương tự cơ chế top 10. Không tạo thêm hiệu ứng khác, không zoom giật, không tự thay thế bảng trái. Mọi thứ giữ phong cách và kích thước cũ.
- Chọn màu xanh lá/emerald rõ trên nền tối (ví dụ #39C98B hoặc #27B97A; tinh chỉnh một màu duy nhất theo ảnh render). Màu này là dấu hiệu tuyến có dữ liệu được chọn, **không có nghĩa là không ùn tắc hoặc tốc độ tốt**. Không sửa legend top 10 để thêm thang đo mới. Có thể ghi ý nghĩa màu xanh trong tooltip/accessible description của lớp mới và tài liệu.
- Khi click đường mới, xuất hiện rider tại mục 3 trên chính đường xanh nổi; quy tắc 120 giây, lifecycle và camera giống top 10.
- Panel phải giữ khung, vị trí, nền, kiểu chữ và nút đóng cũ. **Nội dung chỉ gồm đúng tên đường và vận tốc trung bình (km/h)**, ví dụ bố cục dạng:
  - Tên đường: Nguyễn Văn A (chỉ minh họa cấu trúc, không dùng tên/số này làm dữ liệu)
  - Vận tốc trung bình: [giá trị thật] km/h
  Không hiện rank, tỷ lệ %, số bản ghi, số bản ghi ùn tắc, tổng bản ghi, chiều dài, KPI khác, biểu đồ, thanh tiến trình, hoặc thời gian 2 phút.
- Không highlight xanh hàng top 10 trong sidebar khi một đường ngoài danh sách được chọn. Giữ bảng trái 10 dòng nguyên vẹn, chỉ bỏ trạng thái active cũ khi phù hợp.
- Chuyển dây chuyền top 10 → đường mới → top 10, đóng panel, click đường khác, reset và chọn nhanh khi đang animation: phải hoạt động trơn tru không để sót đường nổi, highlight hay rider.
- Trên thiết bị cảm ứng tap đường hợp lệ để chọn, không yêu cầu hover. Giữ accessibility và gesture map hiện có; không chiếm thao tác kéo/zoom.

### 4.3. Geometry và hit-test có thể mở rộng

Ưu tiên geometry segment đã có trong data: GeoJSON/WKT/polyline hoặc start/end coordinates được xác minh đúng CRS. Nếu chỉ có start/end, dựng đoạn tham chiếu theo nguồn thật và công bố độ chi tiết; không tự bịa đường cong hoặc nối qua khoảng trống. Nếu có OSM IDs, sử dụng đúng ID sau xác minh.

Nếu data chỉ có tên mà không có geometry, dùng nguồn OSM hợp lệ đã được dự án dùng, đối sánh tọa độ, khu vực và tên khi có căn cứ. Không dò tên mơ hồ lấy bừa cả thành phố; không truy vấn toàn bộ highway để coi như đường có data. Cache geometry và metadata nguồn; fetch ngoại tuyến theo batch nhỏ, giới hạn tốc độ, có retry hữu hạn và timeout. Không gọi Overpass/map geocoder khi pointermove hoặc click. Nếu cần mạng ngoài mà môi trường không hỗ trợ, báo rõ và giữ phần có thể triển khai; không giả dữ liệu.

Dùng lớp GeoJSON line hit-test riêng trong MapLibre hoặc spatial/geographic index phù hợp; geometry tương tác phải khớp vị trí thực. Dùng queryRenderedFeatures với vùng vài pixel được kiểm tra thực tế và lọc source/layer ID. Layer cần thực sự query được ở zoom dự kiến; test opacity/visibility theo phiên bản thư viện hiện tại. Nếu nhiều tuyến giao nhau, ưu tiên gần con trỏ nhất, ưu tiên top 10 khi đúng geometry trùng nhau, ổn định ID giữa các frame; không nhấp nháy do giao lộ. Không highlight tất cả đường quanh cursor.

Với nhiều nghìn segment, cân nhắc simplified geometry (giữ topology), spatial index, minzoom, source phân vùng/vector tile hoặc geometry theo vùng nếu cần. Không dựng mesh Three.js cho toàn bộ mạng ở mọi frame. Giữ một lớp nhẹ cho ground hit-test và chỉ dựng/reuse 3D mesh cho tuyến mới được chọn, giữ animation/controller chung với top 10. Throttle pointermove bằng requestAnimationFrame; cập nhật hover chỉ khi road_id thay đổi. Đo hiệu năng và chọn giải pháp phù hợp với kích thước data thật.

## 5. Làm sạch dữ liệu, ngoại lai và tính vận tốc trung bình

### 5.1. Quy tắc làm sạch bắt buộc

Đây là pipeline riêng chỉ để tạo lớp đường mới. Không chỉnh sửa raw files; không sửa kết quả top 10. Đọc file quy tắc làm sạch chính thức nếu tôi đặt kèm data (cấu hình YAML, README, report, mã xử lý của nhóm). Ưu tiên thống nhất phương pháp có căn cứ của nhóm; nếu chưa có quy tắc đầy đủ, tự khảo sát và ghi phương pháp dựa trên chất lượng dữ liệu thực tế.

1. Kiểm tra schema, đơn vị velocity (chỉ đổi sang km/h khi xác nhận được đơn vị gốc), missing, parse number/NaN/Inf, giá trị âm, timestamp, road name/segment_id, geometry và khóa join.
2. Nếu join bảng segments với segment_status, kiểm tra cardinality và khóa trùng, tránh nhân bản bản ghi do many-to-many join. Log số bản ghi orphan và xác định cách xử lý có căn cứ.
3. Chỉ loại bản ghi trùng thật theo khóa định danh hoặc định nghĩa duplicate chính thức. Không gộp tùy tiện các quan sát ở thời điểm khác nhau.
4. Loại missing/non-finite/không parse được ở velocity khỏi phép tính; không thay bằng 0 hay trung bình. Giá trị velocity âm không hợp lệ đối với tốc độ thông thường. Kiểm tra max_velocity, giới hạn hợp lệ, đơn vị và ý nghĩa biến nếu có; không dùng speed limit hoặc max_velocity một cách máy móc để khẳng định mọi lần vượt là lỗi cảm biến.
5. **Không tự động loại velocity = 0 hoặc velocity = 1 km/h, không loại velocity < 5 km/h chỉ vì chúng hiếm hoặc vì muốn tốc độ trung bình cao hơn.** Đây có thể là ùn tắc thật. Nếu bộ quy tắc nhóm đã xác minh một phần v=1 là lỗi ghi nhận, áp dụng đúng điều kiện và kiểm chứng bằng dữ liệu thực tế; không suy rộng thành xóa tất cả v=1.
6. Phát hiện ngoại lai thống kê: khảo sát phân phối velocity và theo nhóm phù hợp (road/segment/nhóm điều kiện có đủ quan sát), cân nhắc IQR, MAD, quy tắc vật lý hoặc temporal consistency. Ghi rõ công thức, cách xử lý MAD/IQR = 0, nhóm ít mẫu, tham số và căn cứ chọn. Các ngưỡng thống kê chỉ tạo cờ nghi vấn, **không tự động xóa các giá trị thực chỉ vì khác biệt**. Chỉ loại ngoại lai khi có lý do hợp lệ như sai đơn vị, lỗi định dạng, vi phạm miền dữ liệu hoặc dấu hiệu lỗi đo có thể kiểm chứng. Nếu dữ liệu chưa đủ căn cứ để loại, giữ lại và báo rõ. Không fit ngưỡng để ép mean về số dự kiến.
7. Báo cáo số hàng trước/sau từng bước, lý do loại, danh sách cờ nghi vấn, thống kê trước/sau theo đường và phân tích độ nhạy nếu cần. Không bịa số liệu. Giữ bảng log chi tiết local, không đưa vào UI hoặc public nếu không cần.
8. Nếu dữ liệu đã làm sạch, kiểm tra lại và tránh loại lặp hoặc thay đổi quy tắc không cần thiết. Đánh dấu nguồn là raw/cleaned và quy trình thực tế đã áp dụng.

### 5.2. Công thức

Vận tốc trung bình theo tên đường/ID đã chuẩn hóa là trung bình cộng của các quan sát vận tốc hợp lệ sau làm sạch:

    mean_velocity(road) = sum(v_i) / n_valid

Mặc định mỗi bản ghi hợp lệ có trọng số bằng nhau. Gộp các bản ghi thuộc đoạn của đúng tuyến, không lấy trung bình không trọng số của các mean segment khi số mẫu mỗi segment khác nhau. Nếu methodology gốc quy định phương pháp khác hoặc có trọng số hợp lệ, phải trình bày rõ, so sánh và áp dụng nhất quán, không lặng lẽ đổi định nghĩa. Đây là vận tốc trung bình quan sát từ dataset, không phải vận tốc hiện tại hoặc thời gian chạy của rider.

Chỉ làm tròn lúc hiển thị (gợi ý 1 hoặc 2 chữ số thập phân, locale vi-VN) và thêm km/h. Giữ độ chính xác float trong dữ liệu tổng hợp. n_valid chỉ phục vụ audit, không xuất vào panel. Nếu n_valid = 0, không tính/rendere số giả.

### 5.3. Pipeline tái lập được

Tạo script preprocessing độc lập, dùng Python hoặc công nghệ có sẵn phù hợp dự án. Đọc đường dẫn input từ CLI/config, không hard-code đường dẫn tuyệt đối hoặc tên máy của tôi. Hỗ trợ data có dung lượng lớn bằng chunks nếu cần; duy trì join và aggregation chính xác, tránh nạp tất cả vào RAM khi không cần.

Đề xuất output mới (không đổi public/data/traffic_statistics.json hay roads.geojson cũ):
- public/data/explorer_roads.geojson hoặc định dạng tối ưu tương đương: geometry, road_id, tên hiển thị, metadata tối thiểu.
- public/data/explorer_statistics.json: road_id, road_name, mean_velocity_kmh, đủ dữ liệu UI cần; không chứa raw timestamp hoặc bản ghi chi tiết.
- báo cáo kiểm định geometry, cleaning summary và cấu hình làm sạch trong thư mục docs hoặc output local phù hợp.
- tests dữ liệu, script README hướng dẫn cách nhập file và chạy pipeline.

Data raw để trong thư mục local riêng, thêm ignore đúng phạm vi và không xóa/di chuyển raw của tôi. Không đưa data raw, thông tin riêng tư, API key, vị trí cá nhân hoặc log chi tiết lên Vercel/public/GitHub. Chỉ xuất geometry và thống kê tổng hợp được phép công khai; báo nếu nguồn có điều kiện sử dụng. Giữ nghĩa vụ attribution OSM/map hiện tại.

Pipeline thực hiện trước build/deploy; không yêu cầu Python chạy ở client hay trên Vercel. Build có thể dùng output đã tạo để deploy website tĩnh. Nếu data chưa được cung cấp, hoàn thành rider và code pipeline/adapter với trạng thái lớp mới chưa có data; không tạo số, tên đường hay geometry giả trong sản phẩm. Khi data được đưa vào, chỉ cần chạy lệnh đã tài liệu hóa rồi build lại. Test fixtures nhỏ tổng hợp chỉ được dùng riêng trong tests, không xuất hiện trên website.

## 6. Giữ nguyên kiến trúc và khả năng deploy

- Tái sử dụng MapLibre custom layer Three.js, projection, route mesh builder, style, cameraController, animationController và selection state hiện có khi khả thi. Thêm riderController và explorer data/interaction module riêng; chọn tên theo conventions hiện tại.
- Dùng một selection resolver phân biệt nguồn top10 và explorer, ưu tiên top10. Không tạo hai hệ thống chọn đường cạnh tranh nhau.
- Lớp dữ liệu mới tải async độc lập: thiếu/lỗi file mới không được làm dashboard cũ kẹt ở “Đang tải dữ liệu…”. Không block khởi tạo top 10 khi explorer đang tải. Không thêm overlay lỗi toàn màn hình chỉ vì file mới thiếu; báo console/dev report hoặc thông báo hiện có khi thực sự cần.
- Không đổi đường dẫn Vite base hoặc Vercel config nếu không cần. Kiểm tra assets/public paths build production, map style/tile requests, không fetch localhost, relative path khi deploy. Không thêm backend, paid API hay yêu cầu key vô cớ.
- Đảm bảo npm run build vẫn tạo dist, kiểm tra serve bản build (không chỉ dev mode), kiểm tra console/network và thử trên kích thước trình chiếu.
- Không đổi dependencies không liên quan. Không tự upload dữ liệu hoặc publish website; chỉ báo lệnh để tôi thực hiện.

## 7. Tự viết prompt bổ sung, thực hiện review và tinh chỉnh

Tôi muốn bạn tự xây dựng prompt chuyên sâu, đóng các vai trò reviewer khác nhau, thực sự áp dụng chúng để hoàn thiện. Lưu prompt tự tạo, phát hiện, thay đổi, kiểm chứng và hạn chế vào docs/UPGRADE_SELF_REVIEW_PROMPTS.md. Không chỉ viết checklist mà không làm. Có thể sử dụng subagent nếu môi trường hỗ trợ; nếu không, lần lượt tự audit theo vai trò. Không tuyên bố đã chạy agent/browser/test nếu chưa thực hiện.

- **Vòng 1 — Regression guardian:** so sánh ảnh baseline và sau sửa ở cùng viewport, camera, selection. Overlay/diff screenshot nếu có thể; mọi khác biệt ngoài rider và tính năng mới phải được sửa về cũ. Kiểm tra CSS/layout/legend/10 dòng/top 10 data/camera. Không dùng review làm lý do redesign.
- **Vòng 2 — Character art director:** tự prompt để nâng độ dễ thương và silhouette xe/người theo đúng mẫu scooter vàng đã chốt, không thử phương án màu hoặc nhân vật khác. Render Trương Định, 3 Tháng 2 và một tuyến nhỏ; đánh giá scale, chất liệu, hướng nhìn, bóng tiếp xúc, độ tương phản và mức độ che đường. Tinh chỉnh model và motion, không đổi appearance của đường/panel.
- **Vòng 3 — Motion/3D engineer:** audit arc length, projection, yaw, z-offset, thời lượng 120s và state race. Kiểm tra 0/60/120s bằng controllable clock trong test và ít nhất một lượt thực tế nếu môi trường cho phép. Thử pan, zoom, resize, đổi nhanh, background tab và reset.
- **Vòng 4 — Data/GIS reviewer:** kiểm tra input thật, schema, đơn vị, join, định nghĩa ngoại lai, zero/one velocities, coverage, trùng top 10, đường trùng tên, geometry và mean. Recompute một số đường độc lập để kiểm chứng. Không tự chọn threshold thiếu căn cứ.
- **Vòng 5 — Map UX & performance:** kiểm tra hover/click tại đường thẳng, giao lộ, nhiều đoạn, top10 và đường không có bản ghi, zoom khác nhau, tap mobile, map tile chậm. Đo thời gian xử lý/hiệu năng có thể đo, tránh memory leak, không đưa network request vào hover.
- **Vòng 6 — Production QA:** kiểm tra production build, Vercel compatibility, data missing, dữ liệu lớn, lỗi file, WebGL và các test cũ. Thử lại sau mỗi sửa lỗi. Review public output để tránh đưa raw data hoặc secret lên Git.
- Tự sinh thêm prompt theo vấn đề thực tế phát hiện. Mỗi vòng phải có tiêu chí kết thúc; không lặp vô hạn và không mở rộng chức năng ngoài yêu cầu.

## 8. Tiêu chí nghiệm thu

1. Overview cũ không thay đổi về bố cục hoặc màu. Khi chọn Trương Định, panel 83,43% và các thông tin, trace, camera, màu đỏ vẫn nguyên bản; chỉ có người đi xe máy mới trên mesh.
2. Test từng tuyến trong 10 tuyến cũ, xác minh rider đi trên phần nổi và không trượt khỏi path. Khi đường có geometry rời, ghi rõ path thực tế dùng cho rider.
3. Xe bắt đầu ở đầu path, tới giữa arc-length ở 60 giây và tới cuối tại 120 giây, sai số test nhỏ theo frame. Không chạy nhanh/chậm phụ thuộc FPS, không biến thời lượng trình diễn thành số liệu vận tốc. Dừng cuối tuyến, không teleport.
4. Hover đường mới có dữ liệu: xanh sáng đúng tuyến. Rời pointer: tắt. Hover đường không có data: không có hiệu ứng mới. Top 10 giữ màu và panel cũ.
5. Click đường mới: nâng mesh xanh, ground trace và camera tương tự cũ, có rider. Panel phải chỉ tên và mean velocity km/h thật; không xuất hiện rank, đếm, %, biểu đồ hay thông tin bổ sung.
6. Chuyển qua lại và reset nhiều lần: duy nhất 1 rider/1 đường nổi selected; không ghost mesh, loop cũ, stale panel hoặc network request hàng loạt.
7. Làm sạch tái lập được, raw file hash không đổi, số bản ghi bị loại có lý do; không xóa vận tốc chậm hợp lệ. Mean khớp phép kiểm tra độc lập. Không có dữ liệu giả trong public.
8. Khi chưa thêm data, lớp mới không làm gián đoạn chức năng cũ. Khi data đủ, số tuyến có dữ liệu và số tuyến geo match phải được đếm từ data thực tế, báo rõ thiếu ở đâu. Không tuyên bố tất cả đường tương tác được nếu còn không có geometry hợp lệ.
9. Kiểm tra màn hình trình chiếu và laptop, mobile, reduced-motion, console, network, hiệu năng. Các test cũ tiếp tục qua; npm run build thành công. Nếu thiếu công cụ để test render, nêu rõ giới hạn, không bịa screenshot hoặc PASS.
10. Không thay đổi bố cục cũ ngoài đúng các trạng thái bổ sung; không đẩy code lên remote hoặc deploy khi chưa được yêu cầu.

## 9. Bàn giao

Thực hiện trực tiếp trên workspace đang mở, không dừng ở kế hoạch hay code mẫu trong chat. Tạo file/module cần thiết, viết test, chạy kiểm thử và sửa lỗi thực tế.

Cuối cùng trả lời ngắn gọn bằng tiếng Việt:
- Đã bổ sung gì, danh sách file chỉnh sửa/thêm mới và lý do từng file.
- Dữ liệu đầu vào phát hiện được, phương pháp làm sạch, báo cáo ngoại lai và số liệu kiểm tra thật nếu có data.
- Coverage geometry và tương tác, danh sách trường hợp chưa xác minh.
- Kết quả build, test cũ/mới, screenshots đã render và các vòng tự prompt-review đã thực hiện.
- Hướng dẫn chính xác nơi đặt data, lệnh preprocessing, npm run dev, npm run build và lệnh Git để tôi tự cập nhật Vercel.
- Mọi giới hạn còn lại; không tuyên bố hoàn thành hạng mục chưa kiểm chứng.

**Bắt đầu ngay. Ưu tiên số một: không phá giao diện cũ. Ưu tiên số hai: rider 3D dễ thương, di chuyển đúng đường trong 120 giây và lớp khám phá đường màu xanh theo dữ liệu thật. Chỉ thêm hai tính năng được yêu cầu, không tự sáng tạo thêm chức năng ngoài phạm vi.**
