# Hướng dẫn test Continuum cho BA

Anh/chị sẽ dùng Claude Code để viết một yêu cầu (Contract) cùng trợ lý Continuum. Anh/chị **không cần gõ lệnh git**. Cả buổi khoảng 60–90 phút. Mục đích là tìm chỗ trợ lý làm chưa tốt, không phải chấm anh/chị.

## 1. Chuẩn bị

| Bước | Việc cần làm                                                                                                | Ai làm                |
| ---- | ----------------------------------------------------------------------------------------------------------- | --------------------- |
| 1    | Cài Claude Code và đăng nhập                                                                                | Anh/chị               |
| 2    | Có sẵn thư mục repo của dự án trên máy, có code thật của hệ thống (để hỏi ở kịch bản B)                      | nhờ DEV/anh làm trước |
| 3    | Đặt file chạy `continuum` vào máy; gõ `continuum --version` trong terminal phải ra số phiên bản             | nhờ DEV/anh làm trước |
| 4    | Đăng nhập GitHub một lần bằng `gh auth login` (cần cho kịch bản C)                                          | nhờ DEV/anh làm trước |
| 5    | Mở terminal trong thư mục repo, chạy `continuum install claude-code`. Lệnh chỉ ghi file, không sửa cài đặt. Repo chưa có `.continuum/config.yaml` (cài lần đầu) thì trước đó chạy `continuum init --language vi`, một lần cho mỗi repo; đã có thì không chạy lại | Anh/chị (hoặc DEV)    |
| 6    | Mở Claude Code trong thư mục repo đó (gõ `claude`)                                                          | Anh/chị               |

Nếu bước 5 báo lỗi, chụp màn hình gửi lại và dừng. Trên macOS, nếu trợ lý báo "hộp an toàn (sandbox) chặn GitHub" thì nhờ DEV chỉnh một cài đặt; anh/chị không cần đăng nhập lại.

**Quy tắc khi test:** nói với trợ lý bằng lời của mình, như nói với đồng nghiệp. Đừng cố "viết prompt hay". Nếu trợ lý bảo anh/chị chạy lệnh nào, hãy ghi lại: đó là lỗi cần báo.

## 2. Bốn kịch bản

### A. Từ yêu cầu mơ hồ đến Contract đạt Readiness Gate

**Anh/chị nói** (chọn một tính năng thật, hoặc dùng câu này): _"Em muốn thêm tính năng cho khách tự huỷ lịch hẹn trên web."_

**Sẽ thấy:** trợ lý nói rõ đang ở Step nào, rồi hỏi từng câu một. Trả lời bằng lời của mình; chỗ chưa biết thì nói "chưa biết". Sau đó trợ lý tách thành các Requirement và tiêu chí chấp nhận, rồi hỏi xác nhận từng mục.

**Dấu hiệu thành công:**

- Câu hỏi ngắn, từng câu một, đúng việc của tính năng.
- Chỗ anh/chị nói "chưa biết" được ghi thành câu hỏi mở, trợ lý không tự bịa đáp án.
- Cuối cùng trợ lý báo Readiness Gate đạt, hoặc nói rõ còn mục nào chưa đạt và vì sao.
- Anh/chị không phải dán cả tài liệu vào khung chat.

### B. Hỏi "hệ thống hiện tại đang làm thế nào"

**Anh/chị nói** (chọn một hành vi anh/chị biết rõ): _"Hệ thống hiện tại đang xử lý thế nào khi khách đặt lịch trùng giờ?"_

**Sẽ thấy:** trợ lý đọc code rồi trả lời bằng lời thường, mỗi ý kèm `đường-dẫn-file:số-dòng`.

**Dấu hiệu thành công:**

- Mỗi ý đều có trích dẫn, và khi anh/chị (hoặc DEV) mở file đó thì thấy đúng.
- Nếu code không cho thấy câu trả lời, trợ lý nói thẳng là không chắc, không đoán.
- Câu hỏi này không làm đổi Contract hay Step nào.

### C. Gửi Contract đi review, không gõ git

**Anh/chị nói:** _"Gửi bản này đi cho mọi người review."_

**Sẽ thấy:** trợ lý tự lo phần git, rồi đưa lại một đường link (pull request) để gửi người review. Nếu có lỗi, trợ lý giải thích bằng lời thường và nói ai cần xử lý.

**Dấu hiệu thành công:**

- Anh/chị không phải gõ hay dán bất kỳ lệnh git nào.
- Có link mở được trên GitHub, trong đó thấy Contract của anh/chị.
- Nếu lỗi: thông báo dễ hiểu, trợ lý không bảo anh/chị tự chạy lệnh, công việc không mất.

### D. Một góp ý review thành Decision (Resolve Review)

**Anh/chị nói** (tự đóng vai người review, hoặc dùng góp ý thật): _"Có người review góp ý: khách chỉ được huỷ trước giờ hẹn ít nhất 2 giờ, không phải 1 giờ. Anh/chị xử lý giúp."_

**Sẽ thấy:** trợ lý hỏi lại nếu góp ý chưa rõ, sửa đúng mục trong Contract, ghi một Decision (ai nêu, quyết gì, vì sao, bỏ phương án nào), rồi đề nghị gửi lại bản mới.

**Dấu hiệu thành công:**

- Có một Decision ghi lý do, và mục liên quan trong Contract đã đổi đúng.
- Trợ lý nói rõ đây là thay đổi lớn (cần review lại) hay chỉ làm rõ câu chữ.
- Không có mục nào khác bị sửa mà anh/chị không biết.

## 3. Gửi lại cho anh

Copy phần dưới, điền, và gửi kèm **bản ghi cuộc trò chuyện** (copy toàn bộ khung chat) hoặc ảnh chụp màn hình các chỗ quan trọng.

```text
Thời gian cả buổi (phút):

Kịch bản A:  có / một phần / không     Thời gian (phút):
  - Số câu trợ lý hỏi:        Bao nhiêu câu hữu ích:
  - Readiness Gate cuối cùng: đạt / không đạt (còn mục nào?)
Kịch bản B:  có / một phần / không     Thời gian (phút):
  - Các trích dẫn file:dòng có đúng khi mở ra xem không?
Kịch bản C:  có / một phần / không     Thời gian (phút):
Kịch bản D:  có / một phần / không     Thời gian (phút):

Trợ lý có bảo anh/chị tự chạy lệnh nào không? Lệnh gì, ở bước nào?
Trợ lý có bắt dán cả tài liệu vào chat không? Ở đâu?
Chỗ nào gây khó hiểu hoặc khó chịu nhất?
Chỗ nào làm tốt nhất?
Ý kiến khác:
```
