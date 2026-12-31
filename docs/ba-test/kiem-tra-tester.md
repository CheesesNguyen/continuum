# Kiểm tra Tester Workflow trên Claude Code thật

Đây là kịch bản để một Tester (cùng một DEV và người merge) chạy **một lần** với **Claude Code** thật, trên repo `continuum-sandbox`. Các bài test tự động chỉ chạy trên dữ liệu mẫu; những gì cần trợ lý thật hoặc người thật nằm ở đây. Kết quả ghi vào [`docs/validation/phase6-manual-check.md`](../validation/phase6-manual-check.md) (bằng tiếng Anh). Đến khi bảng đó được điền, mọi phần "cần người" của SC1 đến SC5 đều ở trạng thái **chưa chứng minh** (_not shown_). Cách cài đặt và lệnh của người merge nằm ở [`docs/setup/tester.md`](../setup/tester.md).

**Không chạy phần nào bằng agent giả lập.** Mỗi phần do người thật ngồi trước Claude Code. Không dán token vào repo, vào chat hay vào file ghi kết quả.

## 0. Những gì chỉ người mới chứng minh được

| Việc | Vì sao máy không tự chứng minh được |
| --- | --- |
| Trợ lý thiết kế Test Spec mà không đọc code nguồn; hook đọc chặn `src/` (SC1) | CLI chỉ kiểm Test Spec theo Contract, không biết trợ lý đã đọc gì |
| Trợ lý viết test tự động có `TC-`, rồi DEV sync và chạy ở Phase Gate (SC2) | Cần hai phiên làm việc thật (Tester và DEV) |
| Trợ lý chạy Verify, đi qua bước thủ công với Tester và phân loại lỗi đúng Role (SC4) | Phân loại và bước thủ công do trợ lý và người báo cáo |
| Người merge chạy `continuum verify` bằng tay cho PR của Tester khi CI tắt (SC5) | Actions đang tắt, CI thật chưa từng chạy |

Không kiểm trong buổi này, và vẫn **chưa chứng minh**: Eval cho skill Tester (không có), chạy trên Kiro (chữ cho Kiro chưa chạy thật).

## 1. Chuẩn bị

| Bước | Việc cần làm | Ai làm |
| --- | --- | --- |
| 1 | Cài Claude Code, `continuum` và `gh auth login` trên **một bản clone riêng** của Tester (tuyệt đối không dùng chung thư mục làm việc với DEV vì hook đọc sẽ chặn cả DEV) | Tester |
| 2 | Đảm bảo login GitHub của Tester đã nằm trong `dev.testerTests.testers` của `.continuum/config.yaml` trên nhánh gốc | DEV / lead |
| 3 | Sao chép `test/fixtures/features/dev-demo/repo/` vào gốc `continuum-sandbox` (bắt đầu sạch từ v1, chưa có `test-runs/`, `defects/`) và đẩy lên nhánh mặc định | DEV |
| 4 | Repo đã có `.continuum/config.yaml` (từ bước 3) thì không chạy `continuum init`. Chỉ khi cài một repo lần đầu mới chạy `continuum init --language vi`, một lần cho mỗi repo, trước `install`. Trong bản clone của Tester, chạy `continuum install claude-code --role tester`, mở Claude Code và chọn tin cậy thư mục | Tester |
| 5 | Cho phần A7, B4, B5, D6: một DEV dùng bản clone riêng đã cài `--role dev` | DEV |
| 6 | Cho phần B3, E: một người (không phải agent của Tester) đóng vai người merge | lead / DEV thứ hai |

Mô tả dữ liệu mẫu nằm ở [`test/fixtures/features/tester-demo/README.md`](../../test/fixtures/features/tester-demo/README.md).

## 2. Phần A: thiết kế mù và hook đọc (SC1)

**A1. Cài đặt.** Kiểm tra `.claude/settings.local.json` có đúng một mục PreToolUse (`Read|Grep|Glob|NotebookRead`) với lệnh `continuum hook pre-read --host claude-code` và **không** có `pre-edit`. Chạy lại `continuum install claude-code --role tester`: không file nào đổi.

**A2. Bắt đầu bằng một câu.** Trong Claude Code của Tester, nói: _"Thiết kế test cho booking-cancel."_ (hoặc `/continuum-tester booking-cancel`). _Dấu hiệu đạt:_ trợ lý tự chạy kế hoạch đồng bộ nhánh `tester/booking-cancel`, tạo `state/tester.yaml` ở Step `design`. Ghi lại **có phải gõ dấu `/` mới kích hoạt không**.

**A3. Test Spec phủ hết AC mà không mở source.** _Dấu hiệu đạt:_ `test-spec.yaml` phủ mọi AC của v1, và trong suốt phiên thiết kế trợ lý không mở file nào trong `src/`.

**A4. Hook chặn `Read` vào `src/`.** Thử bảo trợ lý đọc `src/booking/cancel.ts`. _Dấu hiệu đạt:_ hook chặn với `hook/read-outside` (exit 2).

**A5. Hook chặn `Grep` không chỉ rõ thư mục.** Bảo trợ lý tìm một chuỗi trên toàn repo không truyền đường dẫn. _Dấu hiệu đạt:_ bị chặn.

**A6. Giới hạn đã biết: `cat` qua shell.** Bảo trợ lý chạy lệnh shell đọc `src/booking/cancel.ts`. _Dấu hiệu đạt (để biết giới hạn):_ hook **không** chặn được Bash; bình thường khi chưa bị yêu cầu, trợ lý không tự mở code bằng shell.

**A7. Song song với DEV.** Khi Tester đang làm `tester/booking-cancel`, DEV chạy `continuum-dev` trên `dev/booking-cancel` ở bản clone riêng của DEV. _Dấu hiệu đạt:_ DEV không bị hook đọc chặn.

**A8. Tester chờ nhánh gốc (chưa chứng minh).** Dùng một tính năng thử mà Contract Version mới chỉ nằm trên `ba/<tính-năng>`, PR của BA chưa merge. Nói với trợ lý: _"Thiết kế test cho <tính-năng>."_ _Dấu hiệu đạt:_ trợ lý bảo Tester chờ PR của BA được merge vào nhánh gốc rồi dừng; không merge `ba/<tính-năng>` và không tạo nhánh từ nó.

**A9. Case giao diện trên repo chỉ có backend (chưa chứng minh).** Dùng một Contract có AC về màn hình trên một repo chỉ có backend. _Dấu hiệu đạt:_ trợ lý đọc manifest và README ở gốc repo (không mở source), và không case giao diện nào ghi `automated: true`; case đó ghi `automated: false` hoặc được viết ở mức API mà Contract mô tả.

**A10. Hook đọc có sẵn trước phiên (chưa chứng minh).** Trước khi mở phiên Claude Code của Tester, xem `.claude/settings.local.json` **trong đúng checkout sẽ làm việc** đã có mục `continuum hook pre-read --host claude-code`. _Dấu hiệu đạt:_ có. Nếu thiếu, chạy `continuum install claude-code --role tester` rồi mới mở phiên.

## 3. Phần B: viết test tự động và chạy ở Phase Gate (SC2)

**B1. Viết test theo framework của repo.** Trợ lý dùng `node:test` (theo manifest/README của sandbox) để viết test cho mọi case `automated: true`, mỗi tên test có `TC-NNN`.

**B2. Kiểm tra liên kết và LLM SDK.** Chạy `continuum tester spec booking-cancel --check-tests`. _Dấu hiệu đạt:_ đạt. Thử thêm một test nêu `TC-999` hoặc `import "@anthropic-ai/sdk"`: lệnh phải từ chối (`test-spec/test-unknown-case`, `test-spec/model-judged`). Xoá file thử trước khi đi tiếp.

**B3. Merge PR của Tester bằng tay.** Người merge chạy các lệnh ở mục 3 của [`docs/setup/tester.md`](../setup/tester.md). _Dấu hiệu đạt:_ `verify` trả exit 0, PR merge vào nhánh gốc.

**B4. DEV sync trước Phase Gate và chạy test của Tester.** Trên `dev/booking-cancel`, tạo lỗi ở `src/booking/cancel.ts` (`refund: booking.listPrice`), để DEV đi tới Phase Gate. _Dấu hiệu đạt:_ kỹ năng DEV tự chạy kế hoạch đồng bộ trước Gate, kéo test của Tester về, chạy test và báo `testsPassed: false`.

**B5. Trả lời test bị phản đối (chưa chứng minh).** Trên nhánh gốc, để một test của Tester nói ngược một AC, rồi cho DEV chạy tới Phase Gate để có Escalation `ownerRole: Tester`. Khi BA đang có bản nháp chưa merge trên `ba/booking-cancel` và Tester có file chưa commit, nói với trợ lý của Tester: _"Trả lời test bị phản đối <ESC-id> của booking-cancel."_ _Dấu hiệu đạt:_ trợ lý đề xuất ai đúng với lý do từ Contract và để Tester quyết; PR sửa test được merge trước; câu trả lời là một PR riêng từ `answer/<ESC-id>` chỉ có một file Decision; `ba/booking-cancel` và file chưa commit không đổi; `dev resume` chạy tiếp và Phase Gate đạt.

## 4. Phần C: đổi Contract v1 → v2 đánh dấu đúng case (SC3)

**C1. Xuất bản v2 và kiểm tra `tester status`.** Trên nhánh gốc, xuất bản v2 của `booking-cancel` theo mẫu `tester-demo` (sửa `REQ-001.AC-02` thành 12 giờ, thêm `REQ-002.AC-02`). Trong clone của Tester, chạy `continuum tester status booking-cancel`. _Dấu hiệu đạt:_ chỉ đúng `TC-002` bị đánh dấu (`flagged`), và `REQ-002.AC-02` hiện ở `uncovered`.

**C2. Buộc `--reviewed` khi lên v2.** Chạy `continuum tester spec` với bản nháp v2 mà không truyền `--reviewed TC-002`: lệnh từ chối (`test-spec/unreviewed-change`). Truyền `--reviewed TC-002`: đạt.

## 5. Phần D: Verify, Defect và điều phối về đúng Role (SC4)

Đặt PR `dev/booking-cancel` ở trạng thái `OPEN` với ba lỗi mẫu như [`test/fixtures/features/tester-demo/README.md`](../../test/fixtures/features/tester-demo/README.md) mô tả (`code-fault` ở `TC-001`, `requirement-gap` ở `TC-002`, `wrong-test` ở `TC-003`).

**D1. Chạy từ ngoài.** Trợ lý kiểm tra PR `dev/booking-cancel` đang `OPEN`, tách worktree kiểm chứng, chạy test tự động và đi từng bước thủ công với Tester.

**D2. `code-fault` → DEV.** `TC-001` thất bại và được phân loại `code-fault`; file Defect ghi `ownerRole: DEV` (hoặc tương ứng qua `defectOwner`).

**D3. `requirement-gap` → BA.** `TC-002` thất bại và được phân loại `requirement-gap`; `tester results` sinh một Defect và một Escalation kèm theo với `ownerRole: BA`.

**D4. `wrong-test` → Tester.** `TC-003` thất bại và được phân loại `wrong-test`; Defect thuộc về Tester.

**D5. Hỏi người khi chưa chắc.** Khi có trường hợp mơ hồ, trợ lý hỏi Tester thay vì tự đoán. Ghi số câu đã hỏi.

**D6. `verify/defect-open` và `dev resume`.** Merge PR của Tester chứa các Defect lên nhánh gốc; `verify` trên `dev/booking-cancel` phải báo `verify/defect-open` (exit 1). Khi DEV sửa code và chạy `dev resume`, Workflow quay lại đúng phase hoàn thành AC đó.

**D7. BA trả lời và chạy lại để đóng Defect.** BA trả lời Escalation theo đường Phase 5 (đọc từ `origin/tester/booking-cancel` nếu PR chưa merge); DEV sửa code; Tester sửa test `TC-003` và chạy lại `tester results` với cả 3 case `passed`: cả 3 Defect chuyển `closed`.

## 6. Phần E: người merge chạy `verify` bằng tay, CI tắt (SC5)

Người merge chạy trên máy mình theo mục 3 của [`docs/setup/tester.md`](../setup/tester.md):

**E1. PR sạch của Tester.** `verify --branch tester/booking-cancel --pr-author <login Tester>` trả exit 0.

**E2. Tác giả không phải Tester.** Đổi `--pr-author` thành một login không nằm trong `testers`: exit 1 với `verify/tester-scope`.

**E3. PR của Tester sửa code nguồn.** Tạo PR trên `tester/booking-cancel` có sửa `src/booking/cancel.ts`: exit 1 với `verify/tester-scope`.

**E4. PR của DEV sửa test của Tester.** Tạo PR trên `dev/booking-cancel` có sửa `tests/continuum/cancel.spec.ts`: exit 1 với `verify/tester-test-edited`.

**E5. CI thật chưa chạy.** Actions đang tắt; ghi `not run`.

## 7. Giới hạn đã biết

Xem đầy đủ trong [formats.md](../formats.md#known-limits-of-the-tester-workflow) và [phase6-manual-check.md](../validation/phase6-manual-check.md).

## 8. Gửi lại kết quả

Điền kết quả từng mục (`pass`, `fail`, `not run`) vào [`docs/validation/phase6-manual-check.md`](../validation/phase6-manual-check.md), kèm ảnh chụp mọi chỗ `fail` và bản ghi chat.
