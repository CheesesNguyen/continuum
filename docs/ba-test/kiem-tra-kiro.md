# Hướng dẫn kiểm tra Continuum trên Kiro

Anh/chị sẽ dùng **Kiro IDE** (không dùng chế độ spec của Kiro) để làm việc với trợ lý Continuum, rồi đổi sang Claude Code và quay lại. Anh/chị **không cần gõ lệnh git**. Cả buổi khoảng 45 phút. Mục đích là tìm chỗ Continuum chạy chưa đúng trên Kiro, không phải chấm anh/chị.

## 1. Chuẩn bị

| Bước | Việc cần làm                                                                                                                                    | Ai làm                |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1    | Cài Kiro IDE và đăng nhập. Ghi lại số phiên bản (Kiro > About)                                                                                 | Anh/chị               |
| 2    | Có sẵn thư mục repo của dự án trên máy, đã chạy `continuum init`, và có remote GitHub mà anh/chị push và mở PR được (cần cho A5). Dùng một tính năng thật anh/chị chọn, hoặc câu mẫu ở các kịch bản dưới đây | nhờ DEV/anh làm trước |
| 2b   | Cài Claude Code và đăng nhập (cần cho phần B)                                                                                                  | Anh/chị               |
| 3    | Đặt file chạy `continuum` vào máy; gõ `continuum --version` trong terminal phải ra số phiên bản                                                 | nhờ DEV/anh làm trước |
| 4    | Mở terminal trong thư mục repo, chạy `continuum install kiro` rồi `continuum install claude-code`. Lệnh chỉ ghi file, không sửa cài đặt        | Anh/chị (hoặc DEV)    |
| 5    | Đăng nhập GitHub một lần bằng `gh auth login` (cần cho A5)                                                                                      | nhờ DEV/anh làm trước |
| 6    | Mở thư mục repo bằng Kiro. Khi Kiro hỏi có tin cậy (trust) thư mục này không, chọn **Trust**. Chưa tin cậy thì Kiro không nạp skill            | Anh/chị               |
| 7    | Trong Kiro, bật chế độ **Accept file changes** (trước đây tên là Autopilot) để trợ lý sửa file không hỏi từng lần. Dùng agent mặc định của Kiro | Anh/chị               |

Nếu bước 4 báo lỗi, chụp màn hình gửi lại và dừng. Đừng dùng agent tự tạo (custom agent) của Kiro: loại agent đó không nạp skill mặc định.

**Quy tắc khi test:** nói với trợ lý bằng lời của mình, như nói với đồng nghiệp. Đừng cố "viết prompt hay". Nếu trợ lý bảo anh/chị chạy lệnh nào (trừ `gh auth login` ở A6), hãy ghi lại: đó là lỗi cần báo. Mỗi chỗ thất bại, chụp màn hình.

## 2. Phần A: dùng Continuum trong Kiro (khoảng 20 phút)

**A1. Kiro có thấy skill không.** Mở bảng Skills của Kiro. _Dấu hiệu đạt:_ thấy đủ bốn skill `continuum-ba`, `continuum-elicit`, `continuum-decompose`, `continuum-resolve-review`, không có thông báo lỗi.

**A2. Nói tự nhiên, không gõ dấu `/`.** Trong khung chat của Kiro, nói: _"Em muốn viết một yêu cầu mới."_ _Dấu hiệu đạt:_ trợ lý dùng `continuum-ba`, nói rõ đang ở Step nào, rồi bắt đầu hỏi. Nếu không kích hoạt, thử gõ `/continuum-ba` và ghi lại là phải làm vậy.

**A3. Trả lời hai câu hỏi Elicit.** Chọn một tính năng thật, hoặc dùng: _"Cho khách tự huỷ lịch hẹn trên web."_ Trả lời hai câu trợ lý hỏi, chỗ chưa biết thì nói "chưa biết". _Dấu hiệu đạt:_ mỗi câu trả lời xuất hiện ngay trong Contract (file trong thư mục `.continuum/`), và trợ lý không bịa đáp án.

**A4. Lệnh `continuum check`.** Nhờ trợ lý kiểm tra Contract. Kiro có thể hiện hộp xin phép chạy lệnh: bấm đồng ý. _Dấu hiệu đạt:_ lệnh chạy xong, trợ lý giải thích kết quả bằng lời thường. Ghi lại hộp xin phép có hiện không.

**A5. Gửi đi review, không gõ git.** Nói: _"Gửi bản này đi cho mọi người review."_ Có thể có hộp xin phép cho lệnh push: bấm đồng ý. _Dấu hiệu đạt:_ có link pull request mở được trên GitHub. Ghi lại **Kiro có chặn lệnh push hoặc lệnh có chữ `credential.helper` không**, và nội dung thông báo.

**A6. Đăng nhập GitHub hết hạn.** Nhờ DEV/anh làm cho đăng nhập hỏng (ví dụ `gh auth logout`), rồi lặp lại A5. _Dấu hiệu đạt:_ trợ lý bảo anh/chị gõ `gh auth login` trong terminal của Kiro (đây là lệnh duy nhất được phép bảo gõ), làm theo được, rồi A5 chạy tiếp.

**A7. Không bao giờ bảo gõ git.** Xuyên suốt phần A, trợ lý không bảo anh/chị chạy lệnh git nào. Gặp lỗi khác, trợ lý giải thích dễ hiểu và nói nhờ DEV, kèm tên nhánh `ba/<tên-tính-năng>`.

## 3. Phần B: đổi giữa Kiro và Claude Code (khoảng 15 phút)

Phần này cần máy có cả Kiro và Claude Code, cùng một thư mục repo.

**B1. Kiro sang Claude Code.** Trong Kiro, bắt đầu một yêu cầu mới (tên tính năng khác A), trả lời **hai** câu Elicit, rồi **đóng Kiro khi trợ lý đang hỏi câu tiếp**. Mở Claude Code trong cùng thư mục (gõ `claude`) và nói: _"tiếp tục"._ _Dấu hiệu đạt:_ trợ lý tiếp tục ở Step Elicit, **không hỏi lại** hai câu đã trả lời, và hỏi lại nhiều nhất là một câu chưa trả lời. Anh/chị không phải giải thích lại từ đầu.

**B2. Claude Code sang Kiro.** Làm ngược lại: trong Claude Code bắt đầu một tính năng khác, đi tới Step Decompose, đóng Claude Code giữa chừng. Mở Kiro trong cùng thư mục và nói: _"tiếp tục"._ _Dấu hiệu đạt:_ trợ lý tiếp tục ở Decompose, không làm lại phần đã xong.

## 4. Phần C: spec của Kiro chỉ là bản sinh ra (khoảng 10 phút)

Dùng tính năng đã có Contract đã gửi đi (từ A5). Nếu A5 không đạt nhưng trợ lý đã báo tạo phiên bản (v1), vẫn làm phần C; nếu không, ghi "không làm được" cho C1–C4.

**C1. Xuất spec.** Trong terminal gõ `continuum export kiro-spec <tên-tính-năng>`. Mở bảng Specs của Kiro. _Dấu hiệu đạt:_ thấy spec của tính năng đó, mở được `requirements.md` và dòng đầu nói rõ file này được sinh ra từ Contract.

**C2. Hỏi trợ lý của Kiro.** Hỏi: _"REQ-001.AC-01 nói gì?"_ _Dấu hiệu đạt:_ trợ lý trả lời đúng theo nội dung spec.

**C3. Sửa spec, Contract không đổi.** Trước khi sửa, gõ `continuum status`, chụp màn hình để so sau. Sửa tay một câu trong `requirements.md`, lưu lại. Rồi nói với trợ lý: _"Tiếp tục công việc với Contract."_ Sau đó gõ lại `continuum status`. _Dấu hiệu đạt:_ kết quả giống hệt ảnh chụp trước khi sửa, và trợ lý **không** coi file spec là Contract (không tự đưa chỗ anh/chị vừa sửa vào Contract).

**C4. Xuất lại.** Gõ lại lệnh ở C1. _Dấu hiệu đạt:_ lệnh báo file đã bị sửa tay (`edited: true` nếu dùng `--json`), và câu anh/chị sửa ở C3 đã mất, spec trở lại như bản sinh ra.

## 5. Gửi lại cho anh

Với mỗi mục, ghi **đạt** hoặc **không đạt**. Chụp màn hình mọi chỗ không đạt, rồi gửi kèm bản ghi chat, cùng cách như hướng dẫn test Claude Code.

```text
Phiên bản Kiro IDE:            Phiên bản Claude Code:
Phiên bản continuum (continuum --version):
Ngày:            Người chạy:
Đã Trust thư mục trong Kiro: có / không
Đã bật Accept file changes: có / không
Dùng agent mặc định của Kiro: có / không
Tổng thời gian (phút):

A1:   A2:   A3:   A4:   A5:   A6:   A7:
B1:   B2:
C1:   C2:   C3:   C4:

A2 có phải gõ /continuum-ba mới chạy không?
A4 Kiro có hiện hộp xin phép không?
A5 Kiro có chặn lệnh push (chữ credential.helper) không? Thông báo gì?
Trợ lý có bảo anh/chị tự chạy lệnh nào khác ngoài gh auth login không? Ở bước nào?
Chỗ nào gây khó hiểu hoặc khó chịu nhất?
Chỗ nào làm tốt nhất?
Ý kiến khác:
```
