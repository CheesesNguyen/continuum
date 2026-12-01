<!-- continuum: generated from room-booking-series v2 sha256:6660eecac9c9d125f637e005d5fc6948195207bac50c0405e6b6586c817b67e7; edits are overwritten; change the Contract with the continuum-ba skill -->

continuum: generated from room-booking-series v2 sha256:6660eecac9c9d125f637e005d5fc6948195207bac50c0405e6b6586c817b67e7; edits are overwritten; change the Contract with the continuum-ba skill

# Hủy, check in và check out phòng họp

Quy tắc hủy booking, nhắc check in, check in, tự động giải phóng phòng, xử lý quên check in, check out và các giá trị trạng thái liên quan.

## REQ-001 ‹thiếu: title›

Là người đặt phòng, tôi muốn hủy đặt phòng họp của mình, để để phòng được giải phóng cho người khác khi không còn nhu cầu.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Hủy một booking chưa bắt đầu, kiểm tra phòng trống lại và email xác nhận được gửi

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-001.FLD-01 | Lý do hủy | text | có | maxLength 255 | — | — |
| REQ-001.FLD-02 | Tôi xác nhận muốn hủy đặt phòng này | boolean | có | — | — | — |

### Tiêu chí chấp nhận

1. REQ-001.AC-01: Trong khi booking thường và cuộc họp chưa bắt đầu, hệ thống phải hệ thống cho phép người đặt phòng hủy booking.
2. REQ-001.AC-02: Nếu booking thường và cuộc họp đã bắt đầu thì hệ thống phải hệ thống không cho hủy booking.
3. REQ-001.AC-03: Khi booking bị hủy, hệ thống phải hệ thống giải phóng (release) phòng họp.
4. REQ-001.AC-04: Khi người đặt phòng hủy booking không có setup hoặc teabreak, hệ thống phải hệ thống giải phóng phòng và gửi email MSG-001 cho người đặt phòng (Cc Admin vận hành, người tham gia). — MSG-001: "[Xác nhận] Đã hủy đặt phòng họp"
5. REQ-001.AC-05: Nếu người dùng bấm Xác nhận hủy khi Lý do hủy để trống thì hệ thống phải hệ thống hiển thị MSG-009 và không hủy booking. — MSG-009: "Vui lòng điền lý do hủy đặt phòng và tích chọn xác nhận hủy"
6. REQ-001.AC-06: Nếu người dùng đã điền Lý do hủy, bấm Xác nhận hủy nhưng chưa tick checkbox xác nhận hủy thì hệ thống phải hệ thống hiển thị MSG-009 và không hủy booking. — MSG-009: "Vui lòng điền lý do hủy đặt phòng và tích chọn xác nhận hủy"
7. REQ-001.AC-07: Khi người đặt phòng hủy booking theo series, hệ thống phải hệ thống hủy toàn bộ series, giải phóng phòng họp và gửi email MSG-017 cho người đặt phòng (Cc Admin vận hành, người tham gia). — MSG-017: "[Xác nhận] Đã hủy series đặt phòng họp"
8. REQ-001.AC-08: Nếu người đặt phòng muốn hủy riêng một buổi họp trong series thì hệ thống phải hệ thống không hỗ trợ hủy từng buổi; để giải phóng phòng của buổi đó người đặt phòng dùng chức năng Check out của buổi đó.

## REQ-002 ‹thiếu: title›

Là người đặt phòng hoặc người tham gia, tôi muốn nhận nhắc và check in cuộc họp, để để xác nhận phòng đã đặt được sử dụng thật.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Đặt một cuộc họp, nhận email nhắc trước 30 và 10 phút, check in trong 5 phút đầu và kiểm tra phòng vẫn được giữ

### Tiêu chí chấp nhận

1. REQ-002.AC-01: Trong khi chưa quá 5 phút kể từ giờ bắt đầu họp, hệ thống phải hệ thống cho phép người đặt phòng hoặc người tham gia check in qua link trong email nhắc hoặc link ở Chi tiết đặt phòng và chuyển tới màn hình check in thành công.
2. REQ-002.AC-02: Nếu người dùng mở link check in sau 5 phút kể từ giờ bắt đầu họp thì hệ thống phải link không còn hiệu lực và Chi tiết đặt phòng hiển thị MSG-004. — MSG-004: "Đã hết hạn check-in. Phòng họp đã được giải phóng"
3. REQ-002.AC-03: Khi còn 30 phút trước giờ họp, hệ thống phải hệ thống gửi email nhắc check in MSG-002 cho người đặt phòng và người tham gia. — MSG-002: "[Cổng nội bộ] Nhắc nhở check-in – Cuộc họp bắt đầu sau 30 phút:"
4. REQ-002.AC-04: Khi còn 10 phút trước giờ họp, hệ thống phải hệ thống gửi email nhắc check in MSG-003 cho người đặt phòng và người tham gia. — MSG-003: ‹thiếu: subject›
5. REQ-002.AC-05: Khi người dùng check in sau email nhắc 30 phút, hệ thống phải hệ thống không gửi email nhắc 10 phút.
6. REQ-002.AC-06: Khi còn 8 giờ làm việc trước giờ họp, hệ thống phải hệ thống gửi email nhắc check in MSG-018 cho người đặt phòng và người tham gia. — MSG-018: "[Cổng nội bộ] Nhắc nhở check-in – Cuộc họp bắt đầu sau 8 tiếng:"
7. REQ-002.AC-07: Khi người dùng check in sau email nhắc ở mốc 8 giờ làm việc, hệ thống phải hệ thống không gửi email nhắc 30 phút và 10 phút.
8. REQ-002.AC-08: Trong khi booking theo series chưa được check in thành công, hệ thống phải hệ thống gửi email nhắc check in cho từng buổi họp trong series cho đến khi người dùng check in thành công.
9. REQ-002.AC-09: Đối với trường hợp có booking theo series, hệ thống phải hệ thống yêu cầu check in tại buổi họp đầu tiên của series; sau khi check in thành công, series được kích hoạt và không cần check in ở các buổi sau.
10. REQ-002.AC-10: Khi buổi họp đầu tiên của series đã bị tự động hủy và người đặt phòng check in tại một buổi họp tiếp theo trong series, hệ thống phải hệ thống kích hoạt hiệu lực của series kể từ buổi họp được check in.

## REQ-003 ‹thiếu: title›

Là Admin vận hành, tôi muốn phòng không được check in tự động được giải phóng và người quên check in bị xử lý theo bậc, để để tránh giữ phòng mà không dùng.

- Độ ưu tiên: P2
- Kiểm thử độc lập: Không check in một cuộc họp, kiểm tra phòng được giải phóng sau 5 phút và số lần quên check in tăng 1

### Tiêu chí chấp nhận

1. REQ-003.AC-01: Khi quá 5 phút kể từ giờ bắt đầu họp mà chưa check in, hệ thống phải hệ thống vô hiệu link check in trong email, tự động giải phóng phòng, hiển thị MSG-004 tại Chi tiết đặt phòng và gửi email MSG-005 cho người đặt phòng (Cc Admin vận hành). — MSG-004: "Đã hết hạn check-in. Phòng họp đã được giải phóng" — MSG-005: "[Thông báo] Phòng họp đã được release do không check-in"
2. REQ-003.AC-02: Khi hệ thống ghi nhận lần quên check in thứ 1 hoặc thứ 2 của người đặt phòng, hệ thống phải hệ thống gửi email cảnh báo MSG-006 cho người đặt phòng. — MSG-006: "[Cảnh báo] Bạn đã quên check-in phòng họp"
3. REQ-003.AC-03: Khi hệ thống ghi nhận lần quên check in thứ 3 trở đi của người đặt phòng, hệ thống phải hệ thống gửi email MSG-007 cho Trưởng đơn vị (lấy từ trường Trưởng đơn vị khi đặt phòng), Cc người đặt phòng. — MSG-007: "[Thông báo] Nhân sự quên check-in phòng họp nhiều lần"
4. REQ-003.AC-04: Khi hệ thống ghi nhận lần quên check in thứ 5 của người đặt phòng, hệ thống phải hệ thống khóa quyền đặt phòng của người đó trong 2 tuần và gửi email MSG-008. — MSG-008: "[QUAN TRỌNG] Tài khoản của bạn đã bị khóa quyền đặt phòng"
5. REQ-003.AC-05: Khi hết 2 tuần khóa quyền đặt phòng, hệ thống phải hệ thống đặt lại số lần quên check in về 0.
6. REQ-003.AC-06: Đối với trường hợp có chế tài quên check in, hệ thống phải hệ thống chỉ áp dụng chế tài cho người đặt phòng, không áp dụng cho người tham gia.
7. REQ-003.AC-07: Khi người đặt phòng chưa check in tại buổi họp đầu tiên của series sau 5 phút kể từ giờ bắt đầu họp, hệ thống phải hệ thống tự động hủy buổi họp đó và giải phóng phòng họp.
8. REQ-003.AC-08: Khi một buổi họp trong series chưa được kích hoạt bằng check in và người dùng vẫn chưa check in sau 5 phút kể từ giờ bắt đầu họp, hệ thống phải hệ thống tự động hủy buổi họp đó và giải phóng phòng họp.
9. REQ-003.AC-09: Khi người đặt phòng quên check in tại buổi họp đầu tiên của booking theo series, hệ thống phải hệ thống tính booking theo series là 1 booking và ghi nhận 1 lần quên check in.
10. REQ-003.AC-10: Nếu người đặt phòng không check in ở các buổi họp tiếp theo trong cùng series thì hệ thống phải hệ thống không tính thêm lần quên check in.

## REQ-004 ‹thiếu: title›

Là người đặt phòng, tôi muốn check out cuộc họp, kể cả check out sớm, để để ghi nhận giờ kết thúc thực tế và giải phóng phòng cho người khác.

- Độ ưu tiên: P2
- Kiểm thử độc lập: Check in một cuộc họp, check out sớm, kiểm tra phần thời gian còn lại của phòng được mở cho người khác đặt

### Tiêu chí chấp nhận

1. REQ-004.AC-01: Đối với trường hợp có chức năng check out, hệ thống phải hệ thống chỉ cho người đặt phòng check out, không cho người tham gia.
2. REQ-004.AC-02: Nếu người đặt phòng bấm link check out khi chưa check in thì hệ thống phải hệ thống hiển thị MSG-014 và nút Hủy đặt phòng dẫn tới màn hình Hủy đặt phòng. — MSG-014: "Bạn chưa check in phòng họp. Nếu bạn không có nhu cầu sử dụng nữa, vui lòng hủy đặt phòng."
3. REQ-004.AC-03: Trong khi người đặt phòng đã check in, hệ thống phải hệ thống cho phép check out bất kỳ lúc nào, kể cả sớm hơn giờ kết thúc đã đặt.
4. REQ-004.AC-04: Khi người đặt phòng check out sớm, hệ thống phải hệ thống giải phóng phần thời gian còn lại của phòng cho người khác đặt.
5. REQ-004.AC-05: Khi người đặt phòng bấm Check out sớm, hệ thống phải hệ thống hiển thị màn hình xác nhận với thông tin cuộc họp, MSG-010 và MSG-011. — MSG-010: "Check out. Bạn muốn kết thúc cuộc họp và giải phóng phòng ?" — MSG-011: "Sau khi check out, phòng họp sẽ được giải phóng và có thể được đặt bởi người dùng khác."
6. REQ-004.AC-06: Khi người đặt phòng bấm Xác nhận Check out sớm, hệ thống phải hệ thống hiển thị màn hình check out thành công với MSG-012 và, khi check out sớm hơn giờ kết thúc, MSG-013. — MSG-012: "Check out thành công. Cảm ơn bạn đã sử dụng phòng họp." — MSG-013: "Bạn đã check out sớm hơn thời gian kết thúc. Phòng họp đã được giải phóng và có thể được đặt bởi người dùng khác."
7. REQ-004.AC-07: Đối với trường hợp có booking theo series, hệ thống phải hệ thống để người đặt phòng check out riêng từng buổi họp trong series, mỗi buổi độc lập, và không hỗ trợ check out đồng thời toàn bộ series.

## REQ-005 ‹thiếu: title›

Là người đặt phòng, tôi muốn thấy đúng nút thao tác và trạng thái check in/check out ở Chi tiết đặt phòng, để để biết lúc nào được check in, check out hoặc hủy.

- Độ ưu tiên: P2
- Kiểm thử độc lập: Mở Chi tiết đặt phòng trước, trong và sau các mốc check in và đối chiếu nút và trạng thái hiển thị

### Tiêu chí chấp nhận

1. REQ-005.AC-01: Đối với trường hợp có màn hình Chi tiết đặt phòng, hệ thống phải hệ thống hiển thị trạng thái check in/check out là một trong Chưa check in, Đã check in, Đã check out.
2. REQ-005.AC-02: Trong khi còn 8 giờ làm việc, 30 phút hoặc 10 phút trước giờ họp (các mốc check in), hệ thống phải nút Check in hiển thị; khi bấm, hệ thống hiển thị MSG-016 và chuyển nút sang grey out. — MSG-016: "Check in thành công"
3. REQ-005.AC-03: Trong khi booking đã được check in, hệ thống phải nút Check out sớm hiển thị; trước khi check in, nút mang tooltip MSG-015. — MSG-015: "Yêu cầu check in trước"
4. REQ-005.AC-04: Khi người đặt phòng bấm nút Hủy đặt phòng, hệ thống phải hệ thống chuyển tới trang Hủy đặt phòng.
5. REQ-005.AC-05: Trong khi booking theo series đã được check in hoặc người dùng đã check out buổi hiện tại, hệ thống phải nút Check out buổi hiện tại hiển thị với tooltip MSG-019. — MSG-019: "Chỉ áp dụng cho buổi hiện tại, không checkout cả chuỗi"
6. REQ-005.AC-06: Trong khi booking theo series, hệ thống phải nút Hủy chuỗi đặt phòng hiển thị và dẫn tới trang Hủy đặt phòng; booking thường không hiển thị nút này.
7. REQ-005.AC-07: Trong khi booking theo series, hệ thống phải Chi tiết đặt phòng hiển thị khung lưu ý MSG-020. — MSG-020: "Chuỗi lịch chỉ cần check in ở buổi đầu tiên sử dụng. Nếu không check in buổi đầu, buổi đó sẽ tự hủy, bạn cần check in ở buổi tiếp theo để tiếp tục giữ chuỗi lịch. Các buổi không sử dụng có thể checkout/release bất kỳ lúc nào sau khi đã check in."
8. REQ-005.AC-08: Khi người đặt phòng bấm nút Check out buổi hiện tại, hệ thống phải hệ thống hiển thị màn hình xác nhận check out sớm của buổi hiện tại.

## REQ-006 ‹thiếu: title›

Là người đặt phòng, tôi muốn xem trạng thái các booking trong lịch sử đặt phòng, để để biết booking nào đã xác nhận, đã dùng hoặc đã hủy.

- Độ ưu tiên: P3
- Kiểm thử độc lập: Mở lịch sử đặt phòng có booking ở nhiều trạng thái và đối chiếu nhãn trạng thái trên thẻ cuộc họp

### Tiêu chí chấp nhận

1. REQ-006.AC-01: Đối với trường hợp có thẻ cuộc họp trong lịch sử đặt phòng, hệ thống phải hệ thống hiển thị trạng thái là một trong Đã xác nhận, Đã hủy, Chưa xác nhận, Từ chối, Đã kết thúc.
2. REQ-006.AC-02: Đối với trường hợp có bộ lọc trạng thái đặt phòng, hệ thống phải hệ thống cho chọn một trong Chưa xác nhận, Đã xác nhận, Từ chối, Đã hủy, Đã sử dụng.

## Thông điệp

- MSG-001 (email): "[Xác nhận] Đã hủy đặt phòng họp"
- MSG-002 (email): "[Cổng nội bộ] Nhắc nhở check-in – Cuộc họp bắt đầu sau 30 phút:"
- MSG-003 (email): ‹thiếu: subject›
- MSG-004 (notice): "Đã hết hạn check-in. Phòng họp đã được giải phóng"
- MSG-005 (email): "[Thông báo] Phòng họp đã được release do không check-in"
- MSG-006 (email): "[Cảnh báo] Bạn đã quên check-in phòng họp"
- MSG-007 (email): "[Thông báo] Nhân sự quên check-in phòng họp nhiều lần"
- MSG-008 (email): "[QUAN TRỌNG] Tài khoản của bạn đã bị khóa quyền đặt phòng"
- MSG-009 (error): "Vui lòng điền lý do hủy đặt phòng và tích chọn xác nhận hủy"
- MSG-010 (notice): "Check out. Bạn muốn kết thúc cuộc họp và giải phóng phòng ?"
- MSG-011 (notice): "Sau khi check out, phòng họp sẽ được giải phóng và có thể được đặt bởi người dùng khác."
- MSG-012 (notice): "Check out thành công. Cảm ơn bạn đã sử dụng phòng họp."
- MSG-013 (notice): "Bạn đã check out sớm hơn thời gian kết thúc. Phòng họp đã được giải phóng và có thể được đặt bởi người dùng khác."
- MSG-014 (notice): "Bạn chưa check in phòng họp. Nếu bạn không có nhu cầu sử dụng nữa, vui lòng hủy đặt phòng."
- MSG-015 (notice): "Yêu cầu check in trước"
- MSG-016 (notice): "Check in thành công"
- MSG-017 (email): "[Xác nhận] Đã hủy series đặt phòng họp"
- MSG-018 (email): "[Cổng nội bộ] Nhắc nhở check-in – Cuộc họp bắt đầu sau 8 tiếng:"
- MSG-019 (notice): "Chỉ áp dụng cho buổi hiện tại, không checkout cả chuỗi"
- MSG-020 (notice): "Chuỗi lịch chỉ cần check in ở buổi đầu tiên sử dụng. Nếu không check in buổi đầu, buổi đó sẽ tự hủy, bạn cần check in ở buổi tiếp theo để tiếp tục giữ chuỗi lịch. Các buổi không sử dụng có thể checkout/release bất kỳ lúc nào sau khi đã check in. "

## Câu hỏi mở

- OQ-001: Bảng quy trình nghiệp vụ nói người dùng hủy được trước hoặc sau giờ bắt đầu họp, còn quy tắc hủy nói không cho hủy sau khi họp bắt đầu. Quy tắc nào đúng?
- OQ-002: Thẻ lịch sử không còn trạng thái Đã sử dụng (thay bằng Đã kết thúc) nhưng bộ lọc trạng thái vẫn có Đã sử dụng và không có Đã kết thúc. Giá trị nào đúng?
- OQ-003: Một mục nói người dùng được hủy các buổi chưa diễn ra trong series, mục khác nói chỉ hủy được toàn bộ series và không hủy từng buổi. REQ-001.AC-08 viết theo mục sau. Mục nào đúng?
- OQ-004: Cụm 8 giờ làm việc trước giờ họp chưa định nghĩa giờ làm việc (giờ hành chính, nghỉ trưa, cuối tuần, ngày lễ).

## Tài liệu bổ trợ

- SUP-001 Luồng đặt phòng của người dùng (thiết kế email và màn hình): https://design.example/user-booking-flow#user-booking-flow
