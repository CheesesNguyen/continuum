<!-- continuum: generated from directory-search v2 sha256:83f5fac01193fb3f1264eb35cdde58cdd9bd755be58ce1def4dfd04f09c2d406; edits are overwritten; change the Contract with the continuum-ba skill -->

continuum: generated from directory-search v2 sha256:83f5fac01193fb3f1264eb35cdde58cdd9bd755be58ce1def4dfd04f09c2d406; edits are overwritten; change the Contract with the continuum-ba skill

# Cải tiến Danh bạ nội bộ

Bổ sung nguồn dữ liệu LDAP để hiển thị và sao chép số điện thoại và IPPhone; thay cơ chế tìm kiếm hiện tại bằng Smart Search (gợi ý khi gõ, khớp một phần, không phân biệt dấu, xếp hạng theo độ phù hợp) cùng bộ lọc phòng ban và chức danh chọn nhiều; cập nhật màn hình danh sách liên hệ và ngăn chi tiết liên hệ.

## REQ-001 Tìm kiếm liên hệ theo từ khóa

Là người dùng, tôi muốn tìm liên hệ của nhân viên bằng từ khóa (tên, username, email, số điện thoại, IPPhone) và nhận gợi ý ngay khi gõ, để tìm kiếm nhanh chóng và chính xác thông tin liên hệ của nhân viên.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Gõ "nguyen" vào thanh tìm kiếm, đợi 400 ms, thấy danh sách gợi ý khớp tên, username hoặc email; kết quả khớp tên đứng trước kết quả khớp username và email

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-001.FLD-01 | Thanh tìm kiếm (từ khóa) | text | không | maxLength 255 | chữ, số (0–9) và các ký tự @ . _ - | — |

### Tiêu chí chấp nhận

1. REQ-001.AC-01: Khi người dùng nhập từ 1 ký tự trở lên vào thanh tìm kiếm rồi ngừng gõ 400 ms (debounce áp dụng cho cả 3 thanh tìm kiếm; gõ liên tục chỉ gửi yêu cầu sau khi ngừng gõ), hệ thống phải hệ thống kích hoạt Tìm kiếm gợi ý (Suggestive Search) và hiển thị gợi ý khớp một phần (substring) trên Tên, Username, Email, Số điện thoại, IPPhone; tối đa 10 gợi ý.
2. REQ-001.AC-02: Hệ thống phải tìm kiếm trên thanh tìm kiếm hỗ trợ tìm không dấu và không phân biệt chữ hoa/chữ thường; từ khóa có dấu và không dấu cho cùng một liên hệ trả về kết quả giống nhau.
3. REQ-001.AC-03: Trong khi từ khóa là chữ, hệ thống phải kết quả xếp theo mức độ phù hợp, kết quả phù hợp hơn ở phía trên; xếp theo trường trước (Tên, rồi Username, rồi Email), trong cùng một trường mới xếp theo mức khớp (Khớp hoàn toàn, rồi Bắt đầu bằng từ khóa, rồi Chứa từ khóa).
4. REQ-001.AC-04: Trong khi từ khóa là số, hệ thống phải ưu tiên theo trường: Số điện thoại, rồi IPPhone; trong cùng một trường: Bắt đầu bằng từ khóa, rồi Chứa từ khóa.
5. REQ-001.AC-05: Nếu từ khóa không khớp substring với Tên, Username, Email, Số điện thoại, IPPhone thì hệ thống phải hiển thị thông báo MSG-005. — MSG-005: "Không tìm thấy kết quả phù hợp."
6. REQ-001.AC-06: Trong khi thanh tìm kiếm đang trống, hệ thống phải hiển thị placeholder MSG-001. — MSG-001: "Tìm kiếm tên, username, email, số điện thoại, IPPhone"
7. REQ-001.AC-07: Hệ thống phải thanh tìm kiếm cho phép nhập chữ, số (0–9) và các ký tự @ . _ -; các ký tự đặc biệt khác bị loại bỏ khỏi từ khóa theo REQ-001.AC-08.
8. REQ-001.AC-08: Hệ thống phải với Họ tên và Username, hệ thống giữ nguyên các ký tự @ . _ - và loại bỏ khỏi từ khóa các ký tự đặc biệt còn lại . , ; : ! ? ' " ( ) [ ] { } / \ | + = * &amp; ^ % $ # ~.
9. REQ-001.AC-09: Hệ thống phải với Email, hệ thống giữ nguyên các ký tự @ . _ - và cho tìm theo toàn bộ hoặc một phần email (ví dụ nguyen.van@example.com, nguyen.van, @example.com đều có thể trả về kết quả phù hợp).
10. REQ-001.AC-10: Hệ thống phải với Số điện thoại, hệ thống chỉ lưu và tìm kiếm trên chuỗi số, tự loại bỏ dấu cách, dấu gạch ngang, dấu ngoặc và dấu cộng (ví dụ +84 900 000 000, 84-900-000-000, 0900 000 000 và 0900000000 được hiểu là tương đương).
11. REQ-001.AC-11: Nếu người dùng nhập vượt quá 255 ký tự vào thanh tìm kiếm thì hệ thống phải hệ thống giới hạn tối đa 255 ký tự, không cho nhập thêm.
12. REQ-001.AC-12: Trong khi từ khóa chứa cả chữ và số (ví dụ "phòng 01"), hệ thống phải xử lý như từ khóa chữ, tìm substring trên Tên, Username, Email.
13. REQ-001.AC-13: Khi người dùng nhấn nút Thiết lập lại, hệ thống phải đưa giá trị của cả 3 thanh tìm kiếm (từ khóa, phòng ban, chức danh) về mặc định.
14. REQ-001.AC-14: Khi người dùng nhấn Enter trước khi hết 400 ms, hệ thống phải hệ thống hủy chờ debounce và tìm ngay.

## REQ-002 Lọc theo phòng ban / đơn vị

Là người dùng, tôi muốn chọn một hoặc nhiều phòng ban/đơn vị để lọc danh sách liên hệ, để thu hẹp kết quả về đúng đơn vị cần tìm.

- Độ ưu tiên: P2
- Kiểm thử độc lập: Mở danh sách phòng ban, tick hai đơn vị, thấy kết quả chỉ gồm liên hệ thuộc hai đơn vị đó

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-002.FLD-01 | Bộ lọc phòng ban (dropdown + ô nhập) | text | không | maxLength 255 | Khối A - Trung tâm B - Phòng C | Tất cả Phòng ban/Đơn vị (tick sẵn, nằm đầu danh sách) |

### Tiêu chí chấp nhận

1. REQ-002.AC-01: Khi người dùng nhấn vào dropdown Phòng ban, hệ thống phải hiển thị danh sách đơn vị của ngân hàng (cấp 1 Khối, cấp 2 Trung tâm, cấp 3 Phòng ban) theo format "Khối A - Trung tâm B - Phòng C", mỗi dòng có checkbox; giá trị mặc định MSG-002 nằm đầu danh sách và được tick sẵn. — MSG-002: "Tất cả Phòng ban/Đơn vị"
2. REQ-002.AC-02: Khi người dùng tick chọn nhiều phòng ban trong dropdown (multi-select), hệ thống phải các phòng ban được chọn được đánh dấu bằng checkbox, hệ thống lọc kết quả theo tất cả phòng ban đã chọn.
3. REQ-002.AC-03: Khi người dùng bỏ tick MSG-002 và chọn phòng ban cụ thể, hệ thống phải hệ thống chỉ lọc theo các phòng ban đã tick. — MSG-002: "Tất cả Phòng ban/Đơn vị"
4. REQ-002.AC-04: Khi người dùng tick lại MSG-002, hệ thống phải bỏ chọn tất cả phòng ban cụ thể, trở về trạng thái mặc định hiển thị toàn bộ và tất cả các checkbox đều được tick. — MSG-002: "Tất cả Phòng ban/Đơn vị"
5. REQ-002.AC-05: Khi người dùng nhập từ 1 ký tự trở lên vào ô tìm kiếm phòng ban rồi ngừng gõ 400 ms, hệ thống phải danh sách trong dropdown được lọc theo substring, hỗ trợ không dấu và không phân biệt hoa/thường, sắp xếp Khớp hoàn toàn, rồi Bắt đầu bằng từ khóa, rồi Chứa từ khóa; kết quả hiển thị ngay trong dropdown.
6. REQ-002.AC-06: Nếu từ khóa trong ô tìm kiếm phòng ban không khớp đơn vị nào thì hệ thống phải hiển thị thông báo MSG-006 trong dropdown. — MSG-006: "Không có kết quả phù hợp."
7. REQ-002.AC-07: Hệ thống phải dropdown phòng ban hỗ trợ scroll; với danh sách rất dài, người dùng kết hợp ô tìm kiếm để lọc nhanh.
8. REQ-002.AC-08: Trong khi chưa chọn giá trị nào trong dropdown Phòng ban, hệ thống phải hiển thị placeholder MSG-002. — MSG-002: "Tất cả Phòng ban/Đơn vị"
9. REQ-002.AC-09: Trong khi ô tìm kiếm phòng ban đang trống, hệ thống phải hiển thị placeholder MSG-003. — MSG-003: "Nhập từ khóa"
10. REQ-002.AC-10: Hệ thống phải ô tìm kiếm phòng ban cho phép nhập tên Khối, Trung tâm, Phòng ban với ký tự chữ và số (0–9) và loại bỏ mọi ký tự đặc biệt khác.
11. REQ-002.AC-11: Hệ thống phải với Phòng ban, hệ thống loại bỏ khỏi từ khóa các ký tự đặc biệt . , ; : ! ? ' " ( ) [ ] { } / \ | + = * &amp; ^ % $ # @ ~.
12. REQ-002.AC-12: Nếu người dùng nhập vượt quá 255 ký tự vào ô tìm kiếm phòng ban thì hệ thống phải hệ thống giới hạn tối đa 255 ký tự, không cho nhập thêm.
13. REQ-002.AC-13: Trong khi người dùng đang nhập từ khóa trong ô tìm kiếm của dropdown, nếu một số option đã chọn không khớp từ khóa thì hệ thống phải lựa chọn độc lập với từ khóa; hệ thống vẫn lưu và áp dụng đầy đủ các option đã chọn kể cả option không nằm trong kết quả tìm kiếm hiện tại.
14. REQ-002.AC-14: Trong khi người dùng đã chọn một số option và đang xem kết quả tìm kiếm trong dropdown, hệ thống phải các option đã chọn được ưu tiên hiển thị ở đầu danh sách kết quả; các option còn lại theo thứ tự mặc định.
15. REQ-002.AC-15: Khi người dùng xóa từ khóa trong ô tìm kiếm của dropdown, hệ thống phải tất cả option đã chọn được giữ nguyên và hiển thị, đưa lên đầu danh sách.
16. REQ-002.AC-16: Trong khi người dùng đã nhập từ khóa chính, đã chọn phòng ban và đã chọn chức danh, hệ thống phải hệ thống áp dụng tất cả điều kiện (AND) để lọc kết quả.

## REQ-003 Lọc theo chức danh

Là người dùng, tôi muốn chọn một hoặc nhiều chức danh để lọc danh sách liên hệ, để thu hẹp kết quả về đúng nhóm chức danh cần tìm.

- Độ ưu tiên: P2
- Kiểm thử độc lập: Mở danh sách chức danh, tick hai chức danh, thấy kết quả chỉ gồm liên hệ có hai chức danh đó

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-003.FLD-01 | Bộ lọc chức danh (dropdown + ô nhập) | text | không | maxLength 255 | tên chức danh của ngân hàng | Tất cả Chức danh (tick sẵn, nằm đầu danh sách) |

### Tiêu chí chấp nhận

1. REQ-003.AC-01: Khi người dùng nhấn vào dropdown Chức danh, hệ thống phải hiển thị danh sách chức danh của ngân hàng, mỗi dòng có checkbox; giá trị mặc định MSG-004 nằm đầu danh sách và được tick sẵn. — MSG-004: "Tất cả chức danh"
2. REQ-003.AC-02: Khi người dùng tick chọn nhiều chức danh trong dropdown (multi-select), hệ thống phải các chức danh được chọn được đánh dấu, hệ thống lọc kết quả theo tất cả chức danh đã chọn.
3. REQ-003.AC-03: Khi người dùng nhập từ 1 ký tự trở lên vào ô tìm kiếm chức danh rồi ngừng gõ 400 ms, hệ thống phải danh sách trong dropdown được lọc theo substring, hỗ trợ không dấu và không phân biệt hoa/thường, sắp xếp Khớp hoàn toàn, rồi Bắt đầu bằng từ khóa, rồi Chứa từ khóa; kết quả hiển thị ngay trong dropdown.
4. REQ-003.AC-04: Nếu từ khóa trong ô tìm kiếm chức danh không khớp chức danh nào thì hệ thống phải hiển thị thông báo MSG-006 trong dropdown. — MSG-006: "Không có kết quả phù hợp."
5. REQ-003.AC-05: Hệ thống phải dropdown chức danh hỗ trợ scroll và lọc theo ô tìm kiếm khi danh sách rất dài.
6. REQ-003.AC-06: Trong khi chưa chọn giá trị nào trong dropdown Chức danh, hệ thống phải hiển thị placeholder MSG-004. — MSG-004: "Tất cả chức danh"
7. REQ-003.AC-07: Trong khi ô tìm kiếm chức danh đang trống, hệ thống phải hiển thị placeholder MSG-003. — MSG-003: "Nhập từ khóa"
8. REQ-003.AC-08: Hệ thống phải ô tìm kiếm chức danh cho phép nhập từ khóa với ký tự chữ và số (0–9); ký tự đặc biệt . , ; : ! ? ' " ( ) [ ] { } / \ | + = * &amp; ^ % $ # @ ~ bị loại bỏ.
9. REQ-003.AC-09: Nếu người dùng nhập vượt quá 255 ký tự vào ô tìm kiếm chức danh thì hệ thống phải hệ thống giới hạn tối đa 255 ký tự, không cho nhập thêm.
10. REQ-003.AC-10: Trong khi người dùng đang nhập từ khóa trong ô tìm kiếm của dropdown, nếu một số option đã chọn không khớp từ khóa thì hệ thống phải lựa chọn độc lập với từ khóa; hệ thống vẫn lưu và áp dụng đầy đủ các option đã chọn kể cả option không nằm trong kết quả tìm kiếm hiện tại.
11. REQ-003.AC-11: Trong khi người dùng đã chọn một số option và đang xem kết quả tìm kiếm trong dropdown, hệ thống phải các option đã chọn được ưu tiên hiển thị ở đầu danh sách kết quả; các option còn lại theo thứ tự mặc định.
12. REQ-003.AC-12: Khi người dùng xóa từ khóa trong ô tìm kiếm của dropdown, hệ thống phải tất cả option đã chọn được giữ nguyên và hiển thị, đưa lên đầu danh sách.
13. REQ-003.AC-13: Khi người dùng bỏ tick MSG-004 và chọn chức danh cụ thể, hệ thống phải hệ thống chỉ lọc theo các chức danh đã tick. — MSG-004: "Tất cả chức danh"
14. REQ-003.AC-14: Khi người dùng tick lại MSG-004, hệ thống phải bỏ chọn mọi chức danh cụ thể và trở về trạng thái mặc định, tất cả checkbox đều được tick. — MSG-004: "Tất cả chức danh"

## REQ-004 Điều hướng danh mục danh bạ (thanh bên)

Là người dùng, tôi muốn chuyển giữa các danh mục Tất cả liên hệ, Danh bạ của tôi, Danh sách yêu thích và Nhóm danh bạ từ thanh bên, để chuyển nhanh giữa các danh mục liên hệ.

- Độ ưu tiên: P3
- Kiểm thử độc lập: Nhấn "Danh bạ của tôi" trên thanh bên, thấy danh sách chỉ gồm các liên hệ đã thêm vào danh bạ cá nhân

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-004.FLD-01 | Nút "Tất cả liên hệ" | text | có | — | tên nút kèm số lượng danh bạ của người dùng | — |
| REQ-004.FLD-02 | Nút "Danh bạ của tôi" | text | có | — | tên nút kèm số lượng liên hệ | — |
| REQ-004.FLD-03 | Nút "Danh sách yêu thích" | text | có | — | tên nút kèm số lượng | — |
| REQ-004.FLD-04 | Nhóm danh bạ | text | có | — | tên nút kèm số lượng nhóm | — |

### Tiêu chí chấp nhận

1. REQ-004.AC-01: Khi người dùng nhấn nút "Tất cả liên hệ" trên thanh bên, hệ thống phải hiển thị trang danh sách tất cả liên hệ; nút hiển thị kèm số lượng.
2. REQ-004.AC-02: Khi người dùng nhấn nút "Danh bạ của tôi" trên thanh bên, hệ thống phải hiển thị trang các liên hệ đã thêm vào danh bạ cá nhân; nút hiển thị kèm số lượng.
3. REQ-004.AC-03: Khi người dùng nhấn nút "Danh sách yêu thích" trên thanh bên, hệ thống phải hiển thị trang danh sách yêu thích; nút hiển thị kèm số lượng.
4. REQ-004.AC-04: Khi người dùng nhấn dropdown "Nhóm danh bạ" trên thanh bên, hệ thống phải hiển thị danh sách các nhóm danh bạ của người dùng và cho chọn nhóm cần xem.
5. REQ-004.AC-05: Khi người dùng nhấn "Danh bạ của tôi" hoặc "Danh sách yêu thích" khi đang ở trang Tất cả liên hệ, hệ thống phải hệ thống điều hướng tới trang danh sách tương ứng.
6. REQ-004.AC-06: Trong khi người dùng mới chưa tạo nhóm danh bạ nào, khi người dùng chọn "Nhóm danh bạ", hệ thống phải hiển thị nút "Tạo nhóm mới".

## REQ-005 Xem danh sách tất cả liên hệ

Là người dùng, tôi muốn xem toàn bộ liên hệ của ngân hàng theo trang và thao tác nhanh trên từng dòng (sao chép số điện thoại và IPPhone, thêm/xóa liên hệ, thêm/bỏ yêu thích, chat Teams), để thao tác nhanh trên danh sách mà không phải mở từng liên hệ.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Mở "Tất cả liên hệ", thấy danh sách phân trang; nhấn biểu tượng sao chép số điện thoại trên một dòng và dán ra được đúng số đó

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-005.FLD-01 | Ảnh đại diện | file | có | — | URL ảnh | ảnh mặc định của hệ thống |
| REQ-005.FLD-02 | Họ tên và tài khoản | text | có | maxLength 55 | Họ tên (username) | — |
| REQ-005.FLD-03 | Chức danh | text | có | maxLength 250 | văn bản | — |
| REQ-005.FLD-04 | Phòng ban | text | có | maxLength 250 | văn bản | — |
| REQ-005.FLD-05 | Số điện thoại | text | không | maxLength 15 | như dữ liệu LDAP | — |
| REQ-005.FLD-06 | IPPhone | text | không | maxLength 5 | chuỗi số | — |
| REQ-005.FLD-07 | Phân trang | integer | có | min 1 | số trang | 1 |

### Tiêu chí chấp nhận

1. REQ-005.AC-01: Khi người dùng nhấn tab "Tất cả liên hệ", hệ thống phải hiển thị danh sách liên hệ phân trang, mỗi dòng có Ảnh, Họ tên, Username, Chức danh, Phòng ban, Số điện thoại, IPPhone; tab "Tất cả liên hệ" ở trạng thái được chọn.
2. REQ-005.AC-02: Khi người dùng rê chuột vào biểu tượng Số điện thoại trên dòng liên hệ, hệ thống phải hiển thị tooltip MSG-007. — MSG-007: "Sao chép số điện thoại"
3. REQ-005.AC-03: Khi người dùng rê chuột vào biểu tượng IPPhone trên dòng liên hệ, hệ thống phải hiển thị tooltip MSG-008. — MSG-008: "Sao chép IPPhone"
4. REQ-005.AC-04: Khi người dùng nhấn biểu tượng yêu thích (trắng) trên dòng liên hệ, hệ thống phải hiển thị thông báo MSG-013 và thêm liên hệ vào danh sách yêu thích của người dùng; biểu tượng chuyển sang màu cam. — MSG-013: "Đã thêm {contactName} vào danh sách yêu thích."
5. REQ-005.AC-05: Khi người dùng nhấn biểu tượng yêu thích (cam) trên dòng liên hệ, hệ thống phải hiển thị thông báo MSG-014 và xóa liên hệ khỏi danh sách yêu thích của người dùng; biểu tượng chuyển sang màu trắng. — MSG-014: "Đã bỏ {contactName} khỏi danh sách yêu thích."
6. REQ-005.AC-06: Khi người dùng nhấn biểu tượng xóa trên dòng liên hệ, hệ thống phải hiển thị popup MSG-015 để xác nhận xóa. — MSG-015: "Xóa liên hệ"
7. REQ-005.AC-07: Khi người dùng nhấn nút "Microsoft Teams" trên dòng liên hệ, hệ thống phải hệ thống mở ứng dụng Teams nếu đã cài, nếu chưa thì mở bản web; nếu chưa đăng nhập thì chuyển về màn hình đăng nhập Teams, rồi điều hướng đến màn hình chat với tài khoản tương ứng.
8. REQ-005.AC-08: Trong khi liên hệ chưa nằm trong danh bạ của người dùng đăng nhập, hệ thống phải dòng liên hệ hiển thị nút "Thêm liên hệ" và không hiển thị nút xóa.
9. REQ-005.AC-09: Trong khi liên hệ đã nằm trong danh bạ của người dùng đăng nhập, hệ thống phải dòng liên hệ hiển thị nút xóa và không hiển thị nút "Thêm liên hệ".
10. REQ-005.AC-10: Khi người dùng nhấn nút "Thêm liên hệ" trên dòng liên hệ, hệ thống phải thêm liên hệ vào danh bạ cá nhân và hiển thị toast MSG-010. — MSG-010: "Thêm vào danh bạ thành công."
11. REQ-005.AC-11: Nếu liên hệ không có dữ liệu Số điện thoại (do LDAP không có) thì hệ thống phải bỏ trống phần hiển thị Số điện thoại trên dòng và ẩn nút sao chép số điện thoại của liên hệ này.
12. REQ-005.AC-12: Khi người dùng nhấn sang trang khác trên phân trang, khi đang có bộ lọc hoặc từ khóa, hệ thống phải hệ thống tải và hiển thị danh sách của trang đó (mỗi trang 20 liên hệ, sắp xếp mặc định theo họ tên A đến Z) mà không làm mất bộ lọc và từ khóa hiện tại.
13. REQ-005.AC-13: Hệ thống phải hệ thống hiển thị danh sách toàn bộ liên hệ của ngân hàng dưới dạng phân trang.
14. REQ-005.AC-14: Khi người dùng nhấn "Danh bạ của tôi" hoặc "Danh sách yêu thích", hệ thống phải hệ thống điều hướng tới trang danh sách tương ứng.
15. REQ-005.AC-15: Khi người dùng nhấn biểu tượng Số điện thoại trên dòng liên hệ, hệ thống phải hệ thống sao chép Số điện thoại vào clipboard.
16. REQ-005.AC-16: Khi người dùng nhấn biểu tượng IPPhone trên dòng liên hệ, hệ thống phải hệ thống sao chép IPPhone vào clipboard.
17. REQ-005.AC-17: Khi người dùng nhấn nút "Xác nhận xóa" trong popup xóa liên hệ, hệ thống phải hệ thống xóa liên hệ khỏi danh bạ cá nhân và hiển thị toast MSG-012. — MSG-012: "Xóa liên hệ thành công."
18. REQ-005.AC-18: Nếu liên hệ không có dữ liệu IPPhone thì hệ thống phải bỏ trống phần hiển thị IPPhone trên dòng và ẩn nút sao chép IPPhone của liên hệ này.
19. REQ-005.AC-19: Hệ thống phải số điện thoại hiển thị đúng như dữ liệu LDAP, không chuẩn hóa; nếu có nhiều số thì hiển thị và sao chép số đầu tiên.

## REQ-006 Xem chi tiết liên hệ

Là người dùng, tôi muốn xem chi tiết một liên hệ trong ngăn (drawer) và sao chép nhanh từng trường, thêm liên hệ hoặc gửi tin nhắn Teams, để nắm đủ thông tin liên hệ của đồng nghiệp trong một màn hình và sao chép ngay khi cần.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Nhấn một dòng liên hệ trong kết quả tìm kiếm, thấy ngăn chi tiết có số điện thoại và IPPhone; nhấn biểu tượng sao chép cạnh số điện thoại và dán ra đúng số đó

### Trường dữ liệu

| ID | Tên | Kiểu | Bắt buộc | Giới hạn | Định dạng | Mặc định |
| --- | --- | --- | --- | --- | --- | --- |
| REQ-006.FLD-01 | Ảnh đại diện | file | có | — | URL ảnh | ảnh mặc định của hệ thống |
| REQ-006.FLD-02 | Tên người dùng | text | có | maxLength 55 | văn bản | — |
| REQ-006.FLD-03 | Số điện thoại | text | không | maxLength 15 | như dữ liệu LDAP | — |
| REQ-006.FLD-04 | IPPhone | text | không | maxLength 5 | chuỗi số | — |
| REQ-006.FLD-05 | Chức danh | text | có | maxLength 250 | văn bản | — |
| REQ-006.FLD-06 | Phòng ban | text | có | maxLength 250 | văn bản | — |
| REQ-006.FLD-07 | Email | text | có | maxLength 250 | địa chỉ email | — |

### Tiêu chí chấp nhận

1. REQ-006.AC-01: Khi người dùng nhấn một dòng liên hệ trong danh sách bất kỳ (kết quả tìm kiếm, Tất cả liên hệ, Danh bạ của tôi, Danh sách yêu thích, chi tiết nhóm danh bạ), hệ thống phải hiển thị ngăn chi tiết có Ảnh, Tên, Chức danh, Phòng ban, Email, Số điện thoại, IPPhone.
2. REQ-006.AC-02: Khi người dùng rê chuột vào nút sao chép cạnh một trường (Chức danh, Phòng ban, Email, Số điện thoại, IPPhone), hệ thống phải hiển thị tooltip MSG-009. — MSG-009: "Sao chép thông tin"
3. REQ-006.AC-03: Khi người dùng nhấn nút "Gửi tin nhắn", hệ thống phải hệ thống mở ứng dụng Teams nếu đã cài, nếu chưa thì mở bản web; nếu chưa đăng nhập thì chuyển về màn hình đăng nhập Teams, rồi điều hướng đến màn hình chat với tài khoản đó.
4. REQ-006.AC-04: Khi người dùng nhấn nút "Thêm liên hệ", hệ thống phải thêm liên hệ vào danh bạ và hiển thị toast MSG-010. — MSG-010: "Thêm vào danh bạ thành công."
5. REQ-006.AC-05: Khi người dùng nhấn nút "…", hệ thống phải hiển thị hai nút "Cập nhật nhóm danh bạ" và "Xóa liên hệ".
6. REQ-006.AC-06: Khi người dùng nhấn nút "x" hoặc nút "Đóng", hệ thống phải ngăn chi tiết thu lại và hệ thống đưa người dùng về màn hình danh sách chính trước đó.
7. REQ-006.AC-07: Trong khi liên hệ chưa có trong danh bạ, hệ thống phải hiển thị nút "Thêm liên hệ".
8. REQ-006.AC-08: Trong khi liên hệ đã có trong danh bạ, hệ thống phải ẩn nút "Thêm liên hệ".
9. REQ-006.AC-09: Nếu dữ liệu LDAP của liên hệ trống (không có Số điện thoại, không có IPPhone) thì hệ thống phải các trường Số điện thoại, IPPhone không hiển thị và nút sao chép của các trường không có dữ liệu bị ẩn.
10. REQ-006.AC-10: Trong khi người dùng đang xem chi tiết liên hệ của chính mình, hệ thống phải các nút "Thêm liên hệ", "Xóa liên hệ", "Thêm yêu thích" không hiển thị; nút "Gửi tin nhắn" vẫn hiển thị.
11. REQ-006.AC-11: Trong khi người dùng mới chưa tạo nhóm danh bạ nào, khi người dùng chọn "Nhóm danh bạ", hệ thống phải hiển thị nút "Tạo nhóm mới"; chỉ khi người dùng nhấn nút này mới chuyển tới trang tạo nhóm.
12. REQ-006.AC-12: Khi người dùng nhấn nút sao chép cạnh một trường (Chức danh, Phòng ban, Email, Số điện thoại, IPPhone), hệ thống phải dữ liệu của trường tương ứng được sao chép vào clipboard.

## REQ-007 Nguồn dữ liệu LDAP cho số điện thoại và IPPhone

Là người dùng, tôi muốn thấy số điện thoại và IPPhone của nhân viên, lấy từ nguồn dữ liệu LDAP bên cạnh hệ thống nhân sự, để hệ thống nhân sự hiện chưa cung cấp hai thông tin này.

- Độ ưu tiên: P1
- Kiểm thử độc lập: Chọn một nhân viên có dữ liệu LDAP, thấy số điện thoại và IPPhone đúng với nguồn

### Tiêu chí chấp nhận

1. REQ-007.AC-01: Hệ thống phải số điện thoại và IPPhone của liên hệ lấy từ LDAP.
2. REQ-007.AC-02: Hệ thống phải dữ liệu LDAP được làm mới theo chu kỳ 24 giờ, không truy vấn thời gian thực.
3. REQ-007.AC-03: Hệ thống phải tên, username, email, chức danh và phòng ban của liên hệ vẫn lấy từ hệ thống nhân sự.

## REQ-008 Hiệu năng truy vấn khi chọn nhiều bộ lọc

- Độ ưu tiên: P2
- Kiểm thử độc lập: Chọn rất nhiều phòng ban và chức danh, đo thời gian phản hồi của kết quả

### Tiêu chí chấp nhận

1. REQ-008.AC-01: Trong khi người dùng chọn rất nhiều phòng ban hoặc chức danh cùng lúc, khi người dùng áp dụng các lựa chọn, hệ thống phải hệ thống áp dụng tất cả lựa chọn; với tối đa 50 phòng ban hoặc chức danh được chọn, 95% yêu cầu lọc phản hồi trong 1,5 giây.

## Thông điệp

- MSG-001 (ui-text): "Tìm kiếm tên, username, email, số điện thoại, IPPhone"
- MSG-002 (ui-text): "Tất cả Phòng ban/Đơn vị"
- MSG-003 (ui-text): "Nhập từ khóa"
- MSG-004 (ui-text): "Tất cả chức danh"
- MSG-005 (notice): "Không tìm thấy kết quả phù hợp."
- MSG-006 (notice): "Không có kết quả phù hợp."
- MSG-007 (ui-text): "Sao chép số điện thoại"
- MSG-008 (ui-text): "Sao chép IPPhone"
- MSG-009 (ui-text): "Sao chép thông tin"
- MSG-010 (notice): "Thêm vào danh bạ thành công."
- MSG-012 (notice): "Xóa liên hệ thành công."
- MSG-013 (notice): "Đã thêm {contactName} vào danh sách yêu thích."
- MSG-014 (notice): "Đã bỏ {contactName} khỏi danh sách yêu thích."
- MSG-015 (ui-text): "Xóa liên hệ"

## Tài liệu bổ trợ

- SUP-001 Thiết kế giao diện (Figma)
- SUP-002 Sơ đồ quy trình nghiệp vụ
- SUP-003 Mockup thanh tìm kiếm
- SUP-004 Biểu tượng nút Thiết lập lại
- SUP-005 Mockup danh sách tất cả liên hệ
- SUP-006 Biểu tượng yêu thích (trắng)
- SUP-007 Biểu tượng yêu thích (cam)
- SUP-008 Biểu tượng xóa liên hệ
- SUP-009 Mockup ngăn chi tiết liên hệ
- SUP-010 Mô tả 10 bước quy trình
- SUP-011 Thuật ngữ: HRIS, LDAP, SĐT, cổng nội bộ
- SUP-012 BRD trước đó của module Danh bạ
