# Continuum: những gì đã làm được

> Tài liệu sống để thuyết trình và pitch. Cập nhật sau mỗi đợt làm việc (xem mục 8).
> Mốc hiện tại: 2026-12-31. **Phase 1 đến Phase 6 đã có code trên nhánh chính** (BA, review và Sign-off, Handoff, DEV với Gate và `verify`, Tester với Defect; Adapter Claude Code, Kiro ở mức skill). Đợt 6.1 sửa lỗi tìm ra ở lần chạy thử đầu tiên (mục 3.22) cũng đã ở trên nhánh chính; tại đó 4.530 test pass (1 bỏ qua), độ phủ dòng 98,05%.
> **Đã chứng minh bằng test:** cơ chế của mọi Phase (Gate, Contract Version bất biến, Sign-off không giả được, định tuyến Escalation và Defect, các luật `verify`); SC1 của Phase 1 (agent bắt 8/8 chỗ lệch theo ID) đã chạy thật.
> **Chưa chứng minh:** phần chạy thật của Phase 3, 4, 5, 6 (agent thật, Kiro, Confluence, Jira, Word, hook bắn trong host) chưa được chứng minh; lần chạy thử trên repo thật (mục 3.22) không tính cho tiêu chí nào. Cần bốn kịch bản `docs/ba-test/kiem-tra-*.md`. Phase 2: skill và bộ kit đã xong nhưng **chưa có kết quả Eval tính điểm**; founder đã dừng các lần chạy BA mô phỏng và sẽ cho BA thật thử skill. Repo có remote GitHub riêng tư nhưng Actions đang tắt nên CI chưa từng chạy.
> Chỉ ghi những gì **đã có trong code**; phần chưa làm nằm riêng ở mục 6.

## 0. Kịch bản 5 phút

1. **Vấn đề** (mục 2): yêu cầu không có cấu trúc để kiểm chứng, thay đổi âm thầm, quyết định review biến mất.
2. **Một câu** (mục 1): bộ quy trình chuẩn cho BA, DEV, Tester chạy trong agent mỗi người đang dùng; lưu thành file trong repo, kiểm bằng CLI tất định. Không có app, không có server Continuum.
3. **Luồng:** BA viết Contract trong agent → Readiness Gate → publish version bất biến → review và Sign-off trên Confluence → Handoff → DEV làm theo phase, mỗi phase có Gate, lệch thì Escalation về BA → Tester thiết kế test từ Contract, Defect đi đúng Role → `verify` chặn PR.
4. **Bằng chứng mạnh nhất:** SC1 (agent bắt 8/8 chỗ lệch theo ID Contract, 3/3 lần, khoảng $0,3 mỗi lần) và 53 chỗ hở Readiness Gate tìm ra trên tài liệu BA thật đã ẩn danh. Demo 2 phút: mục 4 rút gọn và `tester status` (mục 4b).
5. **Nói thẳng:** mới có một lần chạy thử trên repo thật, một người đóng cả ba vai và chưa đi tới code (mục 3.22); chưa ai chạy cả luồng; Confluence, Jira, Word, Kiro và CI chưa chạy thật; chưa có đội nào dùng. Bước tiếp theo là bốn kịch bản chạy tay và BA thật thử skill.

## 1. Một câu

Continuum là bộ quy trình chuẩn cho BA, DEV và Tester, chạy ngay trong AI agent mà mỗi người đang dùng (Claude Code, Kiro, Codex, Antigravity). Nó lưu thoả thuận giữa các Role thành file trong repo, và kiểm tra bằng CLI tất định, nên khi DEV nhờ agent code một tính năng, agent đối chiếu với ý định có cấu trúc của BA ở từng Gate và bắt lệch sớm, trước khi thành làm lại.

Không có app Continuum và không có server Continuum nào trong V1.

## 2. Vấn đề

Rút ra từ 6 tài liệu BA thật mà chúng tôi đã phân tích (đã ẩn danh, không nêu tên ngân hàng, hệ thống, tài liệu hay người):

- **Không có cấu trúc để kiểm chứng.** Cả 6 tài liệu không có user story, không có mã định danh cho yêu cầu, không có mức ưu tiên.
- **Luật test được nằm trong ô mô tả.** 35–75% nội dung mỗi tài liệu là bảng field; các luật có thể test nằm lẫn trong ô mô tả, agent và tester phải tự "đào" ra.
- **Thay đổi âm thầm.** Với một cặp tài liệu (bản trước và bản sau), nhật ký thay đổi ghi 1 thay đổi, trong khi khoảng 26 thay đổi khác được sửa mà không ghi.
- **Quyết định review biến mất.** Quyết định nằm trong comment Word và bị xoá ở bản kế tiếp; không còn dấu vết ai quyết, vì sao.
- **Quyết định không có lý do.** Một tài liệu có câu trả lời review "để vào Figma" mà không nêu lý do.
- **Không ai nghiệm thu thật.** Không tài liệu nào có khối ký duyệt được điền.
- **Hở giữa các phần.** Một tài liệu có Message không AC nào dùng đến; một tính năng (tích hợp thư mục người dùng) không có acceptance criterion nào.

## 3. Đã làm được (tính đến hôm nay)

### 3.1 Định dạng Contract

- **Là gì:** Contract là file YAML trong repo, là thứ BA tạo ra và DEV kiểm chứng theo.
- **Vì sao quan trọng:** BA có khuôn rõ ràng; DEV và agent có thứ máy đọc được thay cho file Word.
- **Gồm:**
  - **Requirement:** viết như user story (ai, muốn gì, để làm gì), có priority (P1/P2/P3) và cách test độc lập. Ràng buộc (ví dụ giới hạn thời gian phản hồi) cũng là Requirement, dạng `constraint`.
  - **Acceptance criterion (AC):** lưu dưới dạng các phần EARS (pattern, trigger, state, condition, feature, response), không lưu thành một câu. Nhờ vậy kiểm tra được từng phần và hiển thị được bằng tiếng Việt hay tiếng Anh (xem 3.7).
  - **Field:** mô tả bằng loại, bắt buộc hay không, giới hạn, định dạng, giá trị mặc định. Có 14 loại field (text, số, ngày, email, enum, file...). Viết `none` nghĩa là BA khẳng định không có; thiếu khoá nghĩa là chưa mô tả.
  - **Message:** viết một lần, AC tham chiếu qua ID. Có 4 loại: error, notice, email (to, cc, subject, body) và ui-text (placeholder, tooltip, nhãn nút).
  - **Open Question:** 3 loại: câu hỏi, tài liệu còn thiếu, xung đột giữa các reviewer.
  - **Supporting material:** link, ảnh, tài liệu, ghi chú; không dùng để chấm đúng sai.
  - **Provenance** cho từng mục: `stated` (BA nói), `ai-inferred` (AI suy ra), `confirmed` (BA đã xác nhận).
- **Ví dụ:** "Nếu email không khớp tài khoản nào" là `condition`, "hiển thị MSG-001 và không gửi email" là `response`, `messages: [MSG-001]`. Câu lỗi nằm ở MSG-001, không chép lại trong AC.

### 3.2 Định dạng Decision

- **Là gì:** mỗi Decision là một file ghi lại: quyết gì, ai nêu, ai quyết, vì sao, và những phương án đã bị loại cùng lý do. Các trường *ai quyết* và *vì sao* là bắt buộc.
- **Vì sao quan trọng:** BA và Required Reviewer không còn mất lịch sử quyết định như khi comment Word bị xoá; lý do "để vào Figma" không thể được lưu mà thiếu lý do.
- **Ví dụ:** Decision trả lời một Open Question qua `resolves: [OQ-001]` và ghi `rejected: [{option, why}]`. Decision cũng có thể ghi nó phân loại một sự khác biệt giữa hai Contract Version là Clarification hay Change.

### 3.3 Các định dạng giao thức còn lại

| Định dạng | Dùng để | Điểm đáng nói |
|---|---|---|
| Escalation | Gate dừng lại và chuyển câu hỏi đến Role sở hữu | Yêu cầu về BA, kỹ thuật về DEV; có trạng thái open, answered, closed |
| Defect | Test case fail, luôn gắn với một AC | Phân loại: lỗi code (DEV), thiếu yêu cầu (BA), test sai (Tester) |
| Test Spec | Bộ test case của Tester, mỗi case gắn với AC | Tham chiếu AC được kiểm tra có tồn tại |
| Sign-off record | Bản sao trong repo của một Sign-off | **Không bao giờ tự nó làm Contract thành Contract Ready**: trường `verification` chỉ có thể là `unverified`; `check` bắt buộc nó trỏ đúng một version đã publish và đúng hash của version đó |
| Workflow state | Role đang ở Step nào, các Gate đã chạy ra sao | Chỉ chứa tham chiếu, không có khoá riêng của host; cho phép Host Switch |
| Contract Version | Bản chụp bất biến của Contract kèm content hash | Hash bỏ qua định dạng (khoảng trắng, thứ tự khoá, comment) nhưng đổi khi **ý nghĩa** đổi |
| Config | Cài đặt chung của repo (ngôn ngữ) | `vi` hoặc `en` |

Phase 1 có 9 định dạng file, đều có schema; Phase 4 đến 6 thêm 7 định dạng (xem 3.19 đến 3.21), tổng cộng nay là 16. Contract Version được tạo bằng lệnh `publish` (xem 3.6).

### 3.4 Lệnh `continuum init` và `continuum check`

- **`init`:** tạo `.continuum/config.yaml` và, với `--feature`, một Contract khung. Không bao giờ ghi đè file có sẵn.
- **`check`:** đọc mọi file trong `.continuum/`, báo lỗi YAML, lỗi schema và lỗi toàn vẹn, mỗi lỗi kèm `file:dòng:cột` và mã luật ổn định.
- **Kiểm tra toàn vẹn gồm:** trùng ID; ID con không mang tiền tố Requirement của nó; `feature.id` khác tên thư mục; tên file khác ID; item nằm sai feature; ngày trong ID không có thật; tham chiếu trỏ vào thứ không tồn tại (Open Question, Decision, Escalation, Defect, Test Spec).
- **`--json`:** luôn trả `{ok, data, errors}`, đầu ra giống nhau từng byte giữa các lần chạy. Agent và CI đọc được trực tiếp.
- **Mã thoát:** 0 là ổn, 1 là Gate fail, 2 là file không hợp lệ, 3 là dùng sai lệnh, 4 là lỗi nội bộ.
- **Vì sao quan trọng:** DEV lead và CI có một câu trả lời máy đọc được, không cần hỏi một AI.
- **Readiness Gate:** với feature có file hợp lệ, `check` còn chạy Readiness Gate (xem 3.5); Gate fail thì thoát mã 1.
- **An toàn:** ký tự điều khiển trong file của người dùng được escape ở mọi đầu ra trên terminal; `init` và `publish` không bao giờ ghi qua symlink hay ra ngoài repo.

### 3.5 Readiness Gate

- **Là gì:** 7 luật máy kiểm tra **hình thức** của Contract (không kiểm tra ý nghĩa; chỗ mơ hồ vẫn do Required Reviewer bắt). Mỗi lỗi nêu ID của mục và lý do. Supporting material không bao giờ bị kiểm.
- **Vì sao quan trọng:** BA biết chính xác còn thiếu gì trước khi gửi review; DEV lead và CI có kết quả pass/fail máy đọc. Contract rỗng không còn "qua", và một Decision do AI suy ra không đóng được Open Question.

| Luật | Kiểm tra |
|---|---|
| `gate/ears-parts` | Mỗi AC có đủ các phần theo pattern, không thừa phần |
| `gate/requirement-coverage` | Có ít nhất một Requirement; mỗi Requirement có AC và user story đủ ý |
| `gate/field-complete` | Mỗi Field mô tả đủ 5 thuộc tính (được ghi `none`); `limits: {}` không tính |
| `gate/message-refs` | Message được AC tham chiếu thì tồn tại; mỗi Message có AC dùng |
| `gate/open-questions` | Không còn Open Question mở; đóng được khi có Decision hợp lệ, đã được BA xác nhận |
| `gate/provenance` | Mọi mục `ai-inferred` đã được BA xác nhận |
| `gate/tie-breaker` | Khi config chỉ định một tie-breaker, xung đột giữa các reviewer chỉ được đóng bằng Decision do chính người đó quyết (REV-06) |

- **Bằng chứng (SC2):** trên tài liệu directory-search đã ẩn danh, bản as-found, Gate báo đúng 53 chỗ hở: field-complete 20, open-questions 18, provenance 10, requirement-coverage 4, message-refs 1. Trong đó có một Message không AC nào dùng và một Requirement tích hợp thư mục không có AC. Bản resolved (kèm Decision) báo 0. Test so khớp từng cặp {luật, ID} với bảng kỳ vọng.
- **Lỗ hổng thật trong tài liệu BA:** khi dựng fixture đặt phòng họp (đã ẩn danh) từ tài liệu thật, Readiness Gate bắt được một email nhắc (MSG-003) không có tiêu đề và nội dung chi tiết, trong khi các email nhắc khác có đủ. Lỗ hổng này giờ là một câu hỏi gửi BA, không bị Contract che đi bằng câu "xem thiết kế".

### 3.6 `continuum publish <feature>`: Contract Version bất biến

- **Là gì:** tạo `versions/vN.yaml`, bản chụp Contract cùng các Decision của nó, với content hash tính trên cả hai.
- **Vì sao quan trọng:** review, Sign-off và Handoff luôn gắn với một version cố định; BA và reviewer thấy mọi sửa đổi sau khi publish.
- **Quy tắc:** nội dung không đổi thì không tạo version mới, báo `nothing to publish` và thoát mã 0 (chạy lại an toàn); ghi lại kết quả Gate (trong version và trong `state/ba.yaml`, xem 3.11) nhưng không đòi pass (từ đợt 6.1, DEV không bắt đầu được trên một version trượt Gate, xem 3.22); từ chối khi có file không hợp lệ (mã 2). Hai lệnh publish đồng thời không ghi đè nhau: file được tạo độc quyền, bên thua báo `publish/conflict`.
- **`check` bắt mọi sửa về sau:** `version/hash-mismatch` (version bị sửa), `version/decision-changed` và `version/decision-missing` (Decision mà version liệt kê bị sửa hoặc mất), `version/chain`, `version/gap`, `version/file-name`. Đây là bằng chứng SC3.
- **Giới hạn:** chuỗi hash cho thấy việc sửa, không ngăn được; phần chặn là việc của git và CI `verify` (Phase 5).
- **Ví dụ:** xem mục 4.

### 3.7 Hiển thị AC bằng tiếng Việt và tiếng Anh

- **Là gì:** từ các phần EARS đã lưu, dựng lại một câu hoàn chỉnh theo ngôn ngữ của Contract, kèm nội dung Message được tham chiếu.
- **Vì sao quan trọng:** BA và reviewer đọc tiếng Việt tự nhiên; máy vẫn giữ nguyên dạng có cấu trúc.
- **Dấu hiệu nhìn thấy được:** phần còn thiếu hiện thành `‹thiếu: trigger›`; phần có nhưng pattern không dùng hiện thành `‹không dùng state: "…"›`; Message không tồn tại hiện thành `‹không tồn tại: MSG-009›`. Không có gì bị lặng lẽ bỏ qua.
- **Ví dụ** (pattern `unwanted`, tiếng Việt): "Nếu email không khớp tài khoản nào thì hệ thống phải hiển thị MSG-001 và không gửi email." Từ khoá tiếng Việt cho pattern `optional` ("đối với trường hợp có") là bản tạm, chờ BA duyệt cách dùng từ.

### 3.8 Một file chạy được, không cần Node, không có LLM, không có server

- **Một file chạy:** có script build và cấu hình CI cho `bun build --compile` ra binary cho macOS (Intel, Apple Silicon), Windows và Linux. Người dùng cuối không cần cài Node. Ghi chú: binary đã được build và chạy thử trên macOS Apple Silicon (rà soát cuối Phase 5 và 6 so khớp với `tsx`); Intel, Windows, Linux chưa kiểm vì CI chưa chạy. Phần demo ở mục 4 dùng `tsx`.
- **Không có LLM trong CLI:** CLI không gọi mô hình nào. Phần dependency lúc chạy chỉ có 4 gói (`commander`, `docx`, `yaml`, `zod`; `docx` vào ở Phase 4) và có test canh để không lọt SDK LLM vào.
- **Không có server:** mọi trạng thái là file trong repo. Dữ liệu của ngân hàng không rời repo vì Continuum; công việc AI chạy trong agent mà đội đã dùng.

### 3.9 `continuum status` và Contract Ready

- **Là gì:** `status [feature] [--contract] [--json]` chỉ đọc, cho biết version mới nhất, draft có khác version đó không, Readiness Gate **tính lại** trên version mới nhất và trên draft (không tin kết quả đã lưu), Contract Ready có hay không kèm lý do, số Open Question / Escalation / Defect còn mở (Escalation do Tester mở mà đã có Decision trả lời thì không tính nữa), và Step hiện tại của từng Role. Khi Contract giống version mới nhất và chỉ có Decision mới, `status` nói đúng như vậy thay vì báo nháp đã đổi.
- **Vì sao quan trọng:** BA biết còn thiếu gì trước khi gửi review; DEV lead biết Contract đã đủ điều kiện giao chưa mà không phải hỏi ai.
- **Contract Ready là gì:** Gate qua **và** mọi Required Reviewer có Sign-off đã **xác minh** trên đúng version đó. File Sign-off trong repo không bao giờ làm Contract thành Ready; việc xác minh đến từ Review Surface ở Phase 4. Có test canh (`verified-signoff-guard`): không dòng code nào trong `src/` được tạo hay ép kiểu ra một Sign-off đã xác minh. Version kế tiếp chỉ có Clarification thì thừa hưởng Ready; có bất kỳ Change nào thì cần Sign-off mới.
- **Ví dụ (mục 4):** hôm nay chưa có Required Reviewer hay Sign-off xác minh nào nên chưa version nào Ready; `status` in `Contract Ready: no` kèm từng lý do thay vì im lặng.

### 3.10 `continuum diff` và Change / Clarification

- **Là gì:** `diff <feature> [vA] [vB|draft]` liệt kê mọi mục khác nhau theo ID và theo phần đã đổi, mỗi mục được xếp **Change** hoặc **Clarification**, kèm kết luận chung `overall`.
- **Vì sao quan trọng:** Reviewer và DEV thấy đúng những gì đã đổi giữa hai bản, kể cả các sửa không được ghi trong nhật ký (xem mục 2); chỉ Change mới đòi Sign-off lại.
- **Mặc định là danh sách cho phép:** chỉ những sửa sau là Clarification: `priority` và `independentTest` của Requirement, tiêu đề feature, Supporting material, Open Question thêm mới hoặc được giải quyết, và `ai-inferred` sang `confirmed` mà không đổi gì khác. Mọi thứ khác (phần AC, nội dung Message, thuộc tính Field, xoá mục) là Change.
- **Decision phân loại:** BA có thể hạ một mục xuống Clarification, Reviewer có thể nâng lên Change. Decision mới nhất thắng; hai Decision cùng `createdAt` trên một mục là lỗi (`classification/same-time`) và mục đó tính là Change cho đến khi sửa.
- **Chống giả mạo:** Decision phân loại do AI suy ra (`ai-inferred`) không có hiệu lực, `check` báo `classification/ai-inferred`. `createdAt` của Decision phải cùng ngày với ngày trong ID (`decision/created-at-date`), nên không thể "ghi lùi" hay "ghi tới" ngày để thắng thứ tự.
- **Bằng chứng (SC6):** trên fixture đặt phòng họp đã ẩn danh, `diff` v1 → v2 khớp 30/30 mục và phần đã đổi với đáp án kỳ vọng. Kết quả Change/Clarification của cả 30 mục cũng khớp **bản nháp** đáp án; bài test so khớp kết quả đang được bỏ qua có chủ đích vì đáp án chờ BA trả lời bộ câu hỏi (xem 6).
- **Ví dụ:** xem mục 4: v1 → v2 sửa 2 Message và thêm 4 Message mới, nên `overall: change`.

### 3.11 Workflow state ghi trong repo

- **Là gì:** mỗi lần `publish`, kết quả Gate được thêm vào `state/ba.yaml` (Role, Step, version, đạt hay không, số finding, thời điểm). Lệnh `publish` chạy lại khi nội dung không đổi thì thoát mã 0 và không ghi thêm.
- **Vì sao quan trọng:** BA đổi máy hay đổi agent (Host Switch) mà không mất tiến độ, vì trạng thái là file trong repo, không nằm trong phiên của agent.
- **Bằng chứng (SC4):** xoá sạch HOME, XDG và TMP rồi chạy lại cho `check` và `status` đầu ra giống hệt. Bước kiểm trên binary native đã có trong cấu hình CI nhưng CI chưa từng chạy; mới chạy một lần trên binary `bun-darwin-arm64` cục bộ.
- **Ví dụ:** sau 2 lần publish, `ba.yaml` có 2 mục: v1 `failed` 10 findings, v2 `failed` 13 findings.

### 3.12 `continuum schema export`

- **Là gì:** xuất JSON Schema (Draft 2020-12) cho cả 16 định dạng, `--out <thư mục>` ghi mỗi định dạng một file.
- **Vì sao quan trọng:** DEV lead và CI có thể kiểm file Continuum bằng validator có sẵn, và editor cho gợi ý khi gõ, mà không cần cài CLI.
- **Bằng chứng (SC5):** Ajv (chế độ strict) và Zod đồng ý trên mọi fixture cùng các ca sai có chủ đích. Phép so binary Bun với Node từng byte đã có trong cấu hình CI nhưng CI chưa từng chạy; mới so một lần trên binary `bun-darwin-arm64` cục bộ.
- **Ví dụ (mục 4):** `schema export --out schemas` ra 16 file `*.schema.json`.

### 3.13 `--help` và tài liệu đặc tả
- **`--help`:** mọi lệnh đều có (hôm nay là 23 lệnh cấp đầu). Help gốc liệt kê mã thoát 0 đến 4 và phong bì `--json` `{ok, data, errors}`, nên người mới và agent tự đọc được cách dùng mà không cần hỏi ai.
- **`docs/formats.md`:** tài liệu tham chiếu cho người viết skill và Host Agent: các định dạng file kèm ví dụ YAML, các phần EARS, hash, mọi mã luật, quy tắc Change / Clarification. Một test (`test/docs/formats.test.ts`) giữ tài liệu khớp với code.
- **`docs/restructuring-rules.md`:** quy tắc chung để biến tài liệu BA thành Contract; đây là đầu vào cho BA Base Skill ở Phase 2.
- **`docs/validation/criterion-1.md`:** quy trình và kết quả kiểm SC1 với phiên agent mới (có "Method note"). Bộ kit riêng (ngoài repo) có sẵn một module, các lỗi lệch được gài sẵn và công cụ chấm tự động.

### 3.14 Bằng chứng SC1: agent bắt lệch theo ID

- **Là gì:** phép thử giá trị cốt lõi của Continuum: một coding agent đối chiếu code với ý định có cấu trúc của BA và chỉ ra chỗ lệch, kèm đúng ID trong Contract.
- **Kết quả (2026-11-30):** 3 phiên Claude Code mới, cô lập, chạy model Sonnet; mỗi phiên chỉ nhận một Contract, các Decision của nó và một module code. Cả 3 lần agent tìm đủ 8/8 chỗ lệch được gài sẵn và dẫn đúng ID Contract cho từng chỗ. Không bịa ID, không báo nhầm mồi nhử, trả lời đúng 5/5 câu hỏi về Contract. Founder đã ký bản rà soát độ chính xác của đáp án. Mỗi lần chạy khoảng 1 phút, khoảng $0,3.
- **Nói thẳng về độ khắt khe:** hai vòng chạy trước **không được tính**. Vòng 1: prompt và bộ chấm bị sửa sau khi chạy; về ý, agent đã bắt đủ 8/8, điểm chặt thấp hơn vì lỗi hình thức (ID viết tắt, ghi `line N` thay cho `file:dòng`) và lỗi bộ chấm. Vòng 2: một lần chạy dùng ID viết tắt, mà tiêu chí cấm. Trước vòng tính điểm, một reviewer độc lập tìm và đóng 3 cách qua mặt bộ chấm.
- **Phương pháp:** một operator agent chạy SC1 trong phiên headless cô lập, không plugin, không MCP, không memory, nên lặp lại được và rẻ (xem "Method note" trong `docs/validation/criterion-1.md`).
- **Giới hạn:** đây là một module, một Contract, một model; chưa phải kết luận cho mọi codebase hay mọi host.

### 3.15 Các lệnh CLI mới của Phase 2 (W1)

Mỗi lệnh đều tất định, không gọi mạng, không chạy tiến trình con, và có `--json`. Đây là phần CLI mà các skill BA (mục 3.16) dùng.

- **`continuum start <feature>`**
  - **Là gì:** bắt đầu việc của BA. Không có `--synced` thì chỉ in một "sync plan" git (fetch, chuyển sang nhánh `ba/<feature>`, merge nhánh mặc định) để agent chạy. Có `--synced` thì tạo config, Contract khung và state BA ở Step `elicit`.
  - **Vì sao quan trọng:** BA không phải gõ git; CLI vẫn không tự chạy git (ADR-0007).
- **`continuum step <feature> <step>`**
  - **Là gì:** chuyển Step của BA (elicit → decompose → publish → resolve-review / update). Từ chối bước đi sai luật; khi rời Decompose thì ghi lại kết quả Readiness Gate.
  - **Vì sao quan trọng:** tiến độ nằm trong file repo, không nằm trong trí nhớ của agent.
- **`continuum publish` (mở rộng)**
  - **Là gì:** ngoài tạo version, nay còn in một **git plan** an toàn: nhánh `ba/<feature>`, chỉ thêm file trong `.continuum/`, thông điệp commit và nội dung PR truyền qua file (`-F`, `--body-file`) nên chữ trong Contract không bao giờ đi vào shell; kiểm `gh auth status` trước khi tạo PR; không dùng `-u` hay `--ff-only`. Mọi đối số lệnh đều qua một bước kiểm ký tự chặt.
  - **Vì sao quan trọng:** nội dung do BA hay AI viết không thể biến thành lệnh shell.
- **`continuum decision add`**
  - **Là gì:** ghi một Decision với ID và ngày đúng.
  - **Vì sao quan trọng:** agent không phải tự đặt ID hay ngày, nơi dễ sai nhất.
- **`continuum slots`**
  - **Là gì:** cho biết skill nào đang điền từng Slot. Ở Phase 2 có 3 Slot (Elicit, Decompose, Resolve Review); hôm nay có **7 Slot** (thêm `plan`, `implement` của DEV và `test-design`, `automate` của Tester). Đội có thể gắn skill riêng, ví dụ `clarify` của Spec Kit.
  - **Vì sao quan trọng:** đội giữ được phương pháp của mình mà vẫn theo cùng giao thức (ADR-0003, ADR-0004).
- **`continuum install claude-code`**
  - **Là gì:** chép các skill của Continuum (đã nhúng sẵn trong một binary) vào `.claude/skills/`, và ghi một khối `AGENTS.md` để câu BA nói tự nhiên ("tôi muốn bắt đầu một yêu cầu mới") chuyển tới skill `continuum-ba`. Không bao giờ ghi đè file của người dùng: hoặc làm hết hoặc từ chối hết, dùng manifest có hash file. Không ghi cài đặt của người dùng.
  - **Vì sao quan trọng:** cài một lần, không làm hỏng thứ BA đã có.
- **`classification.items` gọi tên được tiêu đề feature.** Việc này đóng lỗ hổng còn lại từ Phase 1.

**Bộ đánh giá (Eval) cho 3 Base Skill, đã dựng xong:**
- Khung Eval dùng chung chạy hai phiên headless cô lập: phiên của skill, và một "BA giả" chỉ trả lời dựa trên một tài liệu thật. Có phép dò cô lập (probe) và kiểm tra rò rỉ; bắt đúng 8/8 mẫu tấn công thử.
- Mỗi bộ kèm các mẫu "đối kháng" cố tình phải bị chấm trượt. Số mẫu cho kết quả như mong đợi: Elicit 12/12, Decompose 18/18, Resolve Review 7/7.
- Phần chạy nằm trong thư mục riêng tư; tài liệu quy trình công khai là `docs/validation/eval-*.md`.
- **Giới hạn:** đây là công cụ đo; founder đã ký phần khoá đáp án ngày 2026-12-01 (xem 3.17). Chưa có lần Eval nào chạy trên skill thật.

### 3.16 Các skill BA: BA trải nghiệm gì

Đây là phần BA thấy và dùng trong agent của mình. Có 4 skill BA, đều đã nhúng sẵn trong binary. Tính đến Phase 6, `continuum install claude-code` (và `install kiro`) chép tổng cộng **10 skill**: BA 4, DEV 3, Tester 3 (xem mục 5).

- **BA chỉ cần nói tự nhiên.**
  - **Là gì:** lệnh `install` ghi một khối 3 dòng vào `AGENTS.md`. Nhờ đó, một câu như "tôi muốn bắt đầu một yêu cầu mới", bằng tiếng Anh hay tiếng Việt, đưa agent vào skill `continuum-ba`.
  - **Bằng chứng:** đo trên Claude Code (Sonnet), skill được kích hoạt ở mọi lần đo: 3/3 tiếng Anh, 3/3 tiếng Việt; sau khi rút gọn khối còn 4/4.
- **`continuum-ba`: cửa vào, luôn là skill này dẫn đường.**
  - **BA không gõ git.** Mọi bước git (lấy bản mới, chuyển nhánh, đẩy lên, mở PR) đều chạy theo kế hoạch do CLI đưa ra; agent không tự nghĩ lệnh. Nếu repo chưa có remote, skill nói một câu là đang làm việc cục bộ rồi làm tiếp, không dừng.
  - **Xung đột khi gộp nhánh:** skill giải thích từng chỗ xung đột theo ID của mục, nêu cả hai giá trị và hỏi BA chọn bên nào; BA bỏ cuộc thì huỷ gộp an toàn.
  - **Hỏi "hệ thống đang chạy thế nào?":** skill trả lời từ code, dẫn file và dòng, không bắt BA đi qua cả quy trình viết Contract.
  - **Nói đúng ngôn ngữ đã cấu hình** (`vi` hoặc `en`).
- **Ba Base Skill, mỗi skill điền một Slot:**
  - **`continuum-elicit` (khai thác yêu cầu):** viết nháp trước, rồi hỏi tối đa 5 câu. Mỗi câu là một khối có cấu trúc, kèm đề xuất và lý do; mỗi câu trả lời được ghi lại ngay.
  - **`continuum-decompose` (tách yêu cầu):** viết Requirement và acceptance criterion dạng EARS, rồi tự rà lại phần mình vừa viết.
  - **`continuum-resolve-review` (xử lý góp ý):** biến mỗi góp ý của reviewer thành đúng một Decision và phân loại từng cái là Change hay Clarification.
- **Nguồn gốc:** các skill được chắt lọc bằng lời của chúng tôi, không chép nguyên văn. File `NOTICE` ghi công GitHub Spec Kit và bộ skill của Matt Pocock (cả hai giấy phép MIT).
- **Kiểm chất lượng:** một reviewer độc lập (Opus) tìm ra 1 lỗi nghiêm trọng và 7 lỗi mức cao. Hai ví dụ: workspace Eval không có remote git sẽ làm skill dừng; và một luồng xử lý xung đột git do skill tự nghĩ ra. Tất cả đã sửa và kiểm lại, reviewer kết luận skill đủ điều kiện đóng băng.
- **Giới hạn:** các số kích hoạt ở trên là phép đo hành vi nhỏ, chưa phải Eval chấm chất lượng. Chưa Eval nào được tính điểm trên skill thật, và chưa có BA thật dùng.

### 3.17 Chạy thử đầu-cuối: những gì đã bắt được trước khi BA thật dùng

- **Đã dựng thêm (P2-27):** ngoài 3 kit Base Skill còn có một kit cho `continuum-ba` và các kịch bản đầu-cuối SC1, SC2, SC4, SC5 của Phase 2. SC4 chạy Start, Publish và Update trên một repo sandbox GitHub riêng tư thật: hai PR, PR thứ hai mở sau khi PR thứ nhất đã được gộp. SC5 thay Slot Elicit bằng `clarify` của GitHub Spec Kit.
- **Mỗi kịch bản chạy thử một lần (dry run) và tìm ra 4 lỗi sản phẩm thật**, đều đã sửa và commit trước khi đóng băng:
  - Claude Code không cho ghi vào `.git/`, nên file làm việc của Continuum chuyển sang `.continuum/.work/`; file thông điệp của publish nằm trong thư mục git (D36).
  - Sau khi PR 1 được gộp, PR 2 không bao giờ mở; kế hoạch publish nay mở PR mới trong trường hợp đó.
  - Tạo nhánh BA kèm tracking sẽ ghi `.git/config`, mà sandbox chặn; nhánh nay được tạo không tracking.
  - Có lần skill bảo BA tự chạy một lệnh git; skill nay không bao giờ giao một bước git bị lỗi cho BA (D31).
- **Rà soát bảo mật tự động trên mỗi commit tìm ra 2 vấn đề thật, đã sửa:** file làm việc là symlink hoặc đang do git theo dõi nay bị từ chối; và một tình huống chạy đua khi đổi nhánh: CLI nay tự ghi file thông điệp commit và PR, bên trong thư mục git.
- **Đóng băng:** skill và CLI được đóng băng cho các lần chạy tính điểm ở commit `813b537`. Sửa bất kỳ skill, prompt, bộ chạy hay bộ chấm nào sau mốc này thì bộ lần chạy bị ảnh hưởng phải làm lại từ đầu.
- **Reviewer độc lập (Opus) rà toàn bộ kit chấm điểm (P2-28):** 1 lỗi nghiêm trọng, 9 mức cao, 9 mức trung bình, 7 mức thấp. Cả 95 mẫu cũ vẫn chấm đúng như mong đợi. Reviewer viết thêm 27 phép thử tấn công: chỉ 8 bị bắt, 19 cách qua mặt bộ chấm lọt qua.
- **Vì sao đáng nói:** điểm số mà qua mặt được thì không chứng minh gì. Điểm yếu chung là bộ chấm kiểm tra "có" chứ chưa kiểm tra "đúng và trung thực", ví dụ: một sự kiện nằm ở mục nào; một chỉnh sửa cho góp ý có thật sự mang giá trị trong câu trả lời không; một Decision `confirmed` đã thật sự được BA xác nhận chưa; một câu hỏi có được hỏi đúng dạng khối câu hỏi không. Việc sửa đã xong sau 4 vòng, mỗi vòng có Opus kiểm lại và một lần chạy lại độc lập bằng Sonnet (2026-12-01): 171 mẫu chấm đúng như mong đợi, 26 trong 27 phép thử tấn công bị bắt (phép còn lại được quy tắc trích dẫn đã duyệt cho phép), mọi lần chạy thử trung thực vẫn chấm như trước. **Đây là kết quả của bộ chấm, không phải của skill: chưa có Eval tính điểm nào có kết quả.**
- **Quyết định của founder:** founder đã ký phần khoá đáp án của bộ chấm (2026-12-01) và chấp nhận 4 giới hạn đã biết, không giới hạn nào cho phép một lần chạy gian lận qua mà không bị kiểm tay. Các lần chạy tính điểm W4 (bản đóng băng `813b537`) **đã được founder dừng**: BA thật sẽ thử skill thay cho Eval bằng BA mô phỏng (`docs/ba-test/huong-dan-test.md`).
- **Chi phí nói thẳng:** các lần chạy thử đầu-cuối tốn khoảng $121.
- **Giới hạn:** đây là lần chạy thử, không tính điểm. Chưa có BA thật dùng, và chưa có Eval nào được tính điểm trên skill thật.

### 3.18 Phase 3 W1 đến W3: chuẩn bị để cùng bộ skill chạy được trên Kiro

Kế hoạch Phase 3 (Kiro Adapter và chuyển host) đã được founder duyệt ở GATE 1 ngày 2026-12-01. Ba wave (W1, W2, W3) đã xong, đã qua rà soát độc lập bằng Opus và mọi phát hiện đã sửa. **Chưa có gì chạy trong Kiro**; code Phase 3 đã hoàn tất nhưng Phase 3 chưa đóng.

- **Ý nghĩa với founder:** một BA dùng Kiro sẽ nhận đúng bộ skill, đúng CLI và đúng file trạng thái như BA dùng Claude Code. Quy trình nằm trong repo, không nằm trong từng agent, nên đổi agent không phải học lại. Phần riêng của từng host (cách đăng nhập, sandbox, tên công cụ) tách ra file `host.md`, skill dùng chung không còn nhắc đến Claude Code.
- **Cài đặt tách làm hai phần:** phần dùng chung và phần riêng của Claude Code. `continuum install claude-code` cho kết quả giống hệt trước đó, được kiểm bằng file mẫu và một lần so trước/sau trên bản chạy thật. Một luật lint mới chặn adapter này import lén adapter khác.
- **Văn bản riêng của Claude Code chuyển nguyên văn** (817/821 từ giữ đúng thứ tự) vào `hosts/claude-code/continuum-ba/references/host.md`. Đã có `host.md` cho Kiro, trong đó 2 điểm còn ghi là chưa kiểm chứng, chờ kịch bản chạy tay. Một test kiểm mọi mục mà skill dùng chung nhắc đến đều có trong từng `host.md`.
- **Spec của Kiro chỉ là bản dẫn xuất:** có bộ dựng thuần tạo `requirements.md` từ một Contract Version đã publish. Sửa file đó trong Kiro không đổi Contract; Contract trong repo vẫn là nguồn duy nhất. BA được dạy dùng skill Continuum, không dùng chế độ spec của Kiro.
- **W2, lệnh `continuum install kiro`:** chép bốn skill vào `.kiro/skills/` và ghi khối `AGENTS.md` dùng chung. Lệnh không đụng đến `CLAUDE.md`, steering, hook, settings hay file phân quyền của Kiro.
- **W2, lệnh `continuum export kiro-spec <feature> [--version vN]`:** tạo `.kiro/specs/<feature>/requirements.md` từ một Contract Version đã publish, để BA xem trong Kiro. Nếu file đã bị sửa tay thì lệnh ghi đè và báo `edited: true`. Lệnh từ chối nếu có symlink ở bất kỳ cấp nào dưới thư mục gốc repo. Test SC3 cho thấy sửa, xoá hay thêm file spec không đổi một byte nào trong `.continuum/` và không đổi kết quả `check`, `status`, `diff`, `publish`.
- **W2, kiểm tra bản binary:** `install kiro` và `export kiro-spec` cho kết quả giống hệt nhau giữa `tsx` và binary bun (trừ dấu thời gian publish).
- **W2, đọc lại tài liệu Kiro ngày 2026-12-01:** Autopilot đổi tên thành "Accept file changes"; Kiro cần workspace trust trước khi nạp skill, nên kịch bản chạy tay (P3-09) phải có bước này.
- **W3, test chuyển host (Host Switch):** trên repo git thật, Workflow tiếp tục với cùng Step, cùng Gate, cùng Open Question chưa đóng và cùng hash cây `.continuum/` dù chuyển theo thứ tự nào (Claude Code sang Kiro hay ngược lại). Không lệnh Workflow nào ghi ra ngoài `.continuum/` và `.git/continuum/`. Xoá cài đặt của host nào cũng không đổi đầu ra CLI. Một test chặn mọi tên host, kể cả "Claude Code", xuất hiện trong phần lõi dùng chung.
- **W3, kịch bản chạy tay cho Kiro:** `docs/ba-test/kiem-tra-kiro.md` (tiếng Việt, khoảng 45 phút, ba phần A, B, C) và bản ghi kết quả tiếng Anh `docs/validation/kiro-manual-check.md`.
- **W3, sửa sau rà soát cuối bằng Opus:** tuỳ chọn của `export kiro-spec` đổi tên thành `--contract-version vN` và bỏ ca đặc biệt ở argv gốc; tên host được gỡ khỏi chú thích trong lõi dùng chung. Thay đổi lõi dùng chung được đánh giá là nhẹ (tiêu chí 4).
- **Con số:** khoảng 2.509 test pass, độ phủ dòng 99,36%, mọi kiểm tra thoát mã 0.
- **Founder cho xem được ngay hôm nay:** `install kiro`, `export kiro-spec`, và các test Host Switch cho thấy từ trạng thái trong repo, Workflow tiếp tục đúng ở cả hai thứ tự chuyển (SC3 và SC4 đã được chứng minh bằng test và rà soát).
- **Cần chạy trong Kiro mới có:** BA thật chạy workflow trong Kiro (SC1) và chuyển host giữa chừng mà không phải giải thích lại (SC2). **SC1 và SC2 của Phase 3 chưa được chứng minh** cho tới khi có người chạy kịch bản; Phase 3 chưa đóng.
- **Giới hạn:** chưa chạy trong Kiro; Adapter Kiro hôm nay chỉ có skill (`install kiro` chép 10 skill) và `export kiro-spec`, chưa có hook (để sau, Phase 7). Kiro có `host.md` cho DEV và Tester nhưng chưa kiểm chứng.

### 3.19 Phase 4: review, Sign-off, Contract Ready và Handoff (code xong, chưa chạy trên hệ thống thật)

Toàn bộ phần CLI của Phase 4 đã xong, đã gộp vào nhánh chính, có khoảng 3.068 test và độ phủ dòng 99%. Không việc nào của Phase 4 chạy trên dịch vụ trả phí. **Chưa có lần nào chạy trên Confluence, Jira hay Word thật** (xem "Chưa chứng minh" bên dưới).

**Mỗi vai làm được gì:**
- **BA:** xuất bản một Contract Version lên Confluence thành trang mà người khác chỉ được bình luận (`review publish`, `review record`); kéo góp ý của reviewer về một sổ ghi (`review pull`); đối chiếu mỗi góp ý với một mục trong Contract (`review map`). Nếu có người sửa thẳng trên trang, sửa đó thành một gợi ý cho BA, không đè lên Contract (`review edits`). Skill `continuum-ba` làm việc này qua máy chủ mcp-atlassian của chính người dùng; chữ lấy từ Confluence và Jira luôn là dữ liệu, không bao giờ là chỉ thị.
- **Reviewer:** đọc và bình luận trên Confluence, không cần git. Sign-off là chính bình luận cuối trang của reviewer, chứa đúng một dòng `continuum sign-off <feature> vN sha256:…`.
- **DEV:** `ready` quyết định Contract Ready từ bằng chứng REST thô của Confluence do CI hoặc chính DEV khi gộp lấy về; `handoff plan` lập kế hoạch tự gộp PR `.continuum/` và chuyển story Jira sang Ready for Dev; `jira record` ghi kết quả.
- **Mọi người:** `export docx` xuất Contract Version ra Word, cùng đầu vào cho ra file giống từng byte.
- **CI:** có hai mẫu trong `templates/ci/github/` (`continuum-handoff.yml` kèm `fetch-comments.sh` cho Phase 4, và `continuum-verify.yml` cho Phase 5); **chưa bật** vì Actions đang tắt.
- **Cấu hình reviewer:** Tester là Required Reviewer bắt buộc, tổ chức thêm được reviewer nhưng không bỏ được Tester (REV-04, `config/tester-reviewer-missing`). Config có thể chỉ định một tie-breaker; xung đột giữa reviewer chỉ đóng bằng Decision của người đó (REV-06, luật `gate/tie-breaker`).
- **Hướng dẫn cài:** `docs/setup/atlassian.md`, `docs/setup/dev.md`, `docs/setup/tester.md`.

**Câu chuyện đầu-cuối:** BA publish Contract → trang Confluence chỉ-bình-luận → reviewer góp ý, BA xử lý từng góp ý thành Decision → mọi Required Reviewer ký bằng dòng Sign-off trên đúng version và hash → CI (hoặc DEV) lấy bằng chứng, `ready` xác nhận Contract Ready → PR `.continuum/` tự gộp → Jira chuyển Ready for Dev. Jira chỉ là bản sao thông báo một chiều.

**Sign-off không giả được từ máy của BA:** chỉ bằng chứng do một bên mà agent của BA không điều khiển lấy về mới được tính. Bình luận của chính người xuất bản không bao giờ tính; ai đã lưu bất kỳ phiên bản trang nào đều bị coi là người xuất bản. Trong host của BA, Sign-off chỉ mang tính tham khảo ("đã thấy, chờ xác nhận khi gộp"). Chứng minh bằng test: Sign-off giả bị từ chối (SC3); hai góp ý reviewer mâu thuẫn thì Contract vẫn chưa Ready (SC4).

**Rà soát:** reviewer độc lập (Opus) đọc từng wave, tìm ra các đường giả mạo và lỗi symlink thật; rà soát bảo mật tự động từng commit tìm thêm lỗ hổng kiểm lại trong CI và khe prompt-injection. Tất cả đã sửa. Các skill được nhận như hiện có, không qua Eval.

**Giới hạn đã chấp nhận (nói thẳng khi pitch):**
- Chưa có gì kiểm tra nội dung trang Confluence khớp với Contract Version mà reviewer ký (M2).
- Một sửa trực tiếp trên trang làm các Sign-off trước đó hết hiệu lực; reviewer ký lại (M5).
- Khi CI tắt, bảo vệ Sign-off dựa vào việc DEV lấy bằng chứng trước khi gộp.
- Việc hạ một Change xuống Clarification từ Review Surface chưa làm.
- Hiện chỉ hỗ trợ Confluence/Jira Data Center; Cloud làm sau.

**Chưa chứng minh:** SC1 (publish và kéo góp ý), SC2 (sửa trực tiếp thành gợi ý), SC5 (tự gộp và chuyển Jira) và SC6 (docx chuyên nghiệp) chờ một người chạy `docs/ba-test/kiem-tra-review.md` trên Confluence, Jira và Word thật. SC3 và SC4 đã có test.

### 3.20 Phase 5: Workflow của DEV (CLI, skill, Adapter Claude Code và mẫu CI đã có và có test; chưa có agent thật nào chạy cả luồng)

Phase 5 (DEV Workflow và các Gate theo phase) đã được founder duyệt kế hoạch ngày 2026-12-01. W1 xong phần nền: các định dạng file và vài hàm lõi thuần. W2 xong **các lệnh CLI** gắn các lõi đó lại: `dev start|plan|resume`, `gate brief|record`, `escalation answer`, `trace`, `hook pre-edit`, `verify`. W3 xong phần còn lại: skill `continuum-dev` (kèm `continuum-plan`, `continuum-implement`), BA trả lời Escalation trong skill `continuum-ba`, `install claude-code --role dev` (subagent reviewer và hook), mẫu CI (chưa bật), tài liệu, ADR-0009, fixture demo và kịch bản chạy tay. Mọi lệnh đã được test trên repo tạm với fixture. **Chưa có agent thật nào chạy cả luồng**: mọi điều "DEV sẽ thấy khi agent chạy" đều **chưa chứng minh**; phần đã có test được tách riêng bên dưới.

#### Câu chuyện demo (founder kể được; phần "agent tự chạy" là thiết kế, chưa quan sát được)

1. **DEV bắt đầu bằng một lệnh.** DEV nói với Claude Code "làm tính năng booking-cancel" (hoặc `/continuum-dev booking-cancel`). Skill chạy `continuum dev start`, lấy Contract Version đã handoff trên nhánh chính (version phải qua Readiness Gate), đồng bộ nhánh `dev/booking-cancel`, rồi lập kế hoạch từng phase; `dev plan` chỉ nhận kế hoạch phủ hết AC. *Đã có test: các lệnh và luật từ chối. Chưa chứng minh: agent thật tự chạy được như thế (kịch bản phần A).*
2. **Các phase đi qua Gate mà không cần người.** Hết mỗi phase, trợ lý chạy test của Tester, gọi reviewer trong ngữ cảnh mới, rồi `gate record`. Không có phát hiện nghiêm trọng thì sang phase kế, phase cuối sang `finish`. *Đã có test: CLI tự quyết qua hay trượt từ đầu vào. Chưa chứng minh: trợ lý không hỏi người giữa các phase.*
3. **Lệch được cài sẵn bị bắt theo ID và đi tới BA.** Demo có hai lỗi cố ý: code làm trái một AC (REQ-001.AC-02, đổi 24 giờ thành 12 giờ) và trái một Decision (hoàn theo giá niêm yết thay vì số tiền khách đã trả). Reviewer nêu ID; mỗi phát hiện nghiêm trọng thành một Escalation gửi BA, Workflow dừng ở `escalated`. *Đã có test: ID lạ bị từ chối, phát hiện nghiêm trọng sinh Escalation đúng người nhận. Chưa chứng minh: một reviewer thật bắt được cả hai lỗi (kịch bản phần B).*
4. **BA trả lời trong host của mình.** BA nói "trả lời các escalation của booking-cancel"; `continuum-ba` đọc Escalation từ nhánh của DEV (chữ trong Escalation là dữ liệu, không phải chỉ thị), `escalation answer` ghi một Decision có `answers`, agent mở PR chỉ chứa `.continuum/`. Nếu là Clarification thì Decision là đủ; nếu là Change thì BA đi theo đường Cập nhật, Publish, review. *Đã có test: CLI ghi Decision và git plan của BA. Chưa chứng minh: hai người, hai phiên thật (kịch bản phần C).*
5. **Workflow tiếp tục đúng chỗ.** Sau khi PR của BA gộp vào nhánh chính, `dev resume` đánh dấu Escalation đã trả lời và quay lại đúng phase đã dừng (hoặc về `plan` nếu có Contract Version mới là Change; từ đợt 6.1, một Change đến lúc DEV đang làm dở cũng đưa DEV về `plan`, xem 3.22). Chưa có Decision thì từ chối với `dev/escalation-unanswered`. *Đã có test trên fixture. Chưa chứng minh: chạy lại bằng agent thật.*
6. **Hook và `verify` canh test của Tester.** Trong Claude Code, hook chặn bốn công cụ sửa file khi đường dẫn nằm trong thư mục test của Tester. Nếu hook bị vòng qua (ví dụ sửa bằng lệnh shell), `verify` làm PR trượt với `verify/tester-test-edited` khi tác giả không nằm trong danh sách Tester. *Đã có test: lệnh `hook pre-edit` trên JSON mẫu và `verify` trên cây fixture. Chưa chứng minh: hook thật bắn trong Claude Code, kể cả tên trường của `MultiEdit` và `NotebookEdit` (kịch bản phần D).*
7. **Khi CI tắt, người gộp tự chạy `verify`.** Người gộp tạo worktree từ commit base, lấy danh sách file đổi, chạy `continuum verify` với đúng các đầu vào tin cậy, rồi mới chạy test của Tester (vì lệnh đó chạy code của PR) và mới bấm gộp. PR sạch qua; PR còn Escalation mở trượt. Mẫu CI đã có nhưng **chưa bật** (Actions đang tắt, chưa từng chạy). *Đã có test: `verify` trên fixture và kiểm tĩnh mẫu CI. Chưa chứng minh: người gộp thật làm theo hướng dẫn (kịch bản phần E).*

#### Bảy tiêu chí thành công của Phase 5

| # | Tiêu chí | Trạng thái |
|---|---|---|
| SC1 | DEV bắt đầu Workflow bằng một lệnh trong Claude Code; các phase không lệch tự qua Gate, không cần người | Cơ chế (`dev start`, `dev plan`, `gate record`, chuyển sang `finish`) **đã chứng minh bằng test**. Cả luồng tự chạy: **chưa chứng minh (cần chạy kịch bản kiem-tra-dev.md, phần A)** |
| SC2 | Lệch được cài sẵn bị bắt ở Gate và thành Escalation gửi BA | Định tuyến (phát hiện nghiêm trọng nêu ID thật thì trượt Gate và sinh Escalation đúng người nhận, ID lạ bị từ chối) **đã chứng minh bằng test**. Reviewer thật bắt được lỗi trong code demo: **chưa chứng minh (cần chạy kịch bản kiem-tra-dev.md, phần B)** |
| SC3 | BA trả lời trong host của mình, câu trả lời thành Decision, Workflow của DEV tiếp tục | `escalation answer` và `dev resume` (kể cả Change chờ Contract Version mới, và từ chối khi chưa có Decision) **đã chứng minh bằng test**. Vòng hai người, hai host thật: **chưa chứng minh (cần chạy kịch bản kiem-tra-dev.md, phần C)** |
| SC4 | Agent của DEV sửa test của Tester thì hook chặn; hook bị vòng qua thì `verify` chặn | `hook pre-edit` trên JSON mẫu và `verify/tester-test-edited` **đã chứng minh bằng test**. Hook bắn thật trong Claude Code, và subagent reviewer thật không sửa được file: **chưa chứng minh (cần chạy kịch bản kiem-tra-dev.md, phần D)** |
| SC5 | `verify` làm trượt PR bỏ qua Contract Ready, để Escalation mở, hay gỡ một Gate của Continuum | Toàn bộ các luật trên cây fixture **đã chứng minh bằng test**; nhánh đầu không làm một luật tin cậy qua được. CI thật: **chưa chứng minh** (Actions tắt). Đường người gộp chạy tay khi CI tắt: **chưa chứng minh (cần chạy kịch bản kiem-tra-dev.md, phần E)** |
| SC6 | Mọi Requirement truy ra được AC, test case và thay đổi code | `trace` trên fixture (Requirement, AC, test case, phase, file; chỗ thiếu) **đã chứng minh bằng test**. Code ghi trong phase là do agent khai; chạy `trace` trên bản demo được in ở kịch bản phần A7 |
| SC7 | Kế hoạch để sót AC bị CLI từ chối | `dev plan` từ chối `dev/ac-uncovered`, `dev/ac-unknown`, `dev/phase-empty`, `dev/phase-duplicate`, và `verify` kiểm lại: **đã chứng minh bằng test**. Vế "skill DEV qua Eval" **không làm** (founder bỏ Eval ở Phase 5) |

Bảng ghi kết quả chạy tay là `docs/validation/phase5-manual-check.md`; hôm nay mọi ô còn trống.

#### Giới hạn đã chấp nhận (nói thẳng khi pitch)

- **Reviewer là một model.** CLI chỉ kiểm phát hiện trích đúng ID thật và định tuyến; không kiểm được reviewer có đọc kỹ hay có đúng không. Một agent có thể nộp danh sách phát hiện rỗng. `verify` kiểm các Gate đã chạy, không kiểm chúng kết luận gì.
- **Kết quả Gate và danh sách file của phase do agent tự ghi.** Chúng chỉ làm một luật trượt thêm, không bao giờ làm một luật tin cậy qua; nhưng chúng chỉ cho thấy một agent trung thực đã theo giao thức, và các liên kết code của `trace` là điều agent khai.
- **Duyệt kế hoạch (`planApproval`) và kiểm tra thêm (`extraChecks`) tắt mặc định và chưa ghi lại được.** Chưa có lệnh CLI nào ghi kết quả của hai Gate này. Nếu tổ chức bật một trong hai trong config tin cậy thì `verify` báo `verify/gate-missing` cho tới khi có lệnh ghi; không được sửa tay `state/dev.yaml` để vượt qua. Cài đặt mặc định không bị ảnh hưởng.
- **Hook chỉ là lớp phản hồi sớm.** Chỉ có trên Claude Code, chỉ thấy bốn công cụ sửa file (không thấy lệnh shell), và bỏ qua khi không đọc được đầu vào. Kiro, Codex, Antigravity chưa có hook (Phase 7). Trên host không có subagent, reviewer không phải ngữ cảnh mới.
- **`verify` không chạy test của Tester.** Mẫu CI chạy lệnh test như một bước riêng, sau `verify` vì lệnh đó chạy code của PR. Test thật của Tester đến ở Phase 6.
- **Xoá file Escalation trong nhánh đầu làm `verify` không thấy nó**, và symlink trong nhánh đầu trỏ vào thư mục Tester không được `verify` thấy (hook vẫn chặn sửa qua link).
- **Bản sao sửa của workflow CI chạy ngay trong PR của nó.** Mẫu CI chỉ an toàn khi repo có ruleset bảo vệ `.github/**`; chưa kiểm được vì Actions tắt.
- **Khi CI tắt, an toàn chỉ bằng người gộp có chạy `verify` hay không.** Người gộp là người cuối.
- **"Đã handoff" nghĩa là "có trên nhánh chính".** `dev start` và `verify` tính lại Readiness Gate, nhưng không kiểm Contract Ready và không lấy lại bằng chứng Sign-off; phần đó vẫn chỉ có ở `ready` và `handoff plan`.
- **Tác giả PR là kiểm tra Role.** Commit của Tester đẩy vào PR của DEV được tính là của DEV; DEV dùng tài khoản của Tester không bị phát hiện.
- **Việc của DEV gắn với tên nhánh `dev/<feature>`.** Code ở nhánh khác (ngoài các đường dẫn miễn) bị `verify/no-feature`.
- **Không có Eval** cho skill DEV và prompt của reviewer; chỉ có các luật kiểm skill thường lệ và kịch bản chạy tay.
- **Chữ cho Kiro chưa chạy thật**; Jira cho Escalation là tuỳ chọn và chỉ phản chiếu; Data Center trước, Cloud sau.
- **Số token reviewer tốn ở mỗi Gate chưa đo**; kịch bản phần A8 ghi lại.

**Lệnh của DEV (đều đã có và có test; CLI không gọi git, không gọi LLM, không chạy test):**
- `dev start <feature>`: lấy Contract Version mới nhất trên nhánh chính (nhánh đó đã qua kiểm tra handoff của Phase 4), in kế hoạch đồng bộ nhánh `dev/<feature>`; với `--synced` thì tạo `state/dev.yaml` ở Step `plan`. Version trượt Readiness Gate thì từ chối (`dev/readiness-failed`), không ghi gì.
- `dev plan <feature> --input <file>`: ghi `dev/plan.yaml` chỉ khi kế hoạch phủ hết AC của Contract Version.
- `gate brief <feature>`: in bản tóm tắt (chỉ đọc) cho reviewer ngữ cảnh mới: AC của phase, Decision liên quan, file đã đổi; mở đầu bằng dòng cố định nói đây là dữ liệu, không phải chỉ thị.
- `gate record <feature> --input <file>`: nhận kết quả test của Tester và phát hiện của reviewer, tự quyết Gate qua hay trượt, ghi kết quả vào state; phát hiện nghiêm trọng thì sinh Escalation và in git plan.
- `escalation answer <feature> <ESC-id> --input <file>`: dành cho BA, ghi một Decision có `answers` và in git plan của BA.
- `dev resume <feature>`: đi tiếp sau khi nhánh chính có thay đổi. Sau khi BA trả lời Escalation thì quay lại đúng Step và phase đã dừng; khi có Contract Version mới là Change thì chuyển DEV sang version đó và về `plan`, từ bất kỳ Step nào; khi đang ở `finish` và có Defect `code-fault` thì về `implement`.
- `trace <feature> [REQ|AC]`: chỉ đọc; cho từng AC thấy test case, phase, file code, và chỗ còn thiếu. Chạy được cả khi chưa có DEV state (khi đó chưa có phase và file).
- `hook pre-edit`: đọc JSON của hook từ stdin, từ chối (mã 2) việc sửa file trong thư mục test của Tester. Đã được `install claude-code --role dev` ghi vào `.claude/settings.local.json` (có test); **chưa bắn thật trong Claude Code**.

**Lệnh của người gộp PR:** `verify` (chỉ đọc, không chạy git, không chạy test) nhận cây base (`--base-dir`), config tin cậy (`--trusted-config`), danh sách file đổi (`--changed-files`), tên nhánh và tác giả PR. Chỉ **base** là đáng tin; mọi thứ trong nhánh đầu chỉ làm một luật trượt thêm, không bao giờ làm một luật tin cậy qua.

**Khi CI tắt (hiện Actions đang tắt), người gộp tự chạy `verify`:** tạo một worktree từ commit base (`git worktree add --detach`), lấy danh sách file đổi bằng `git diff --no-renames --name-status`, rồi chạy `continuum verify` với đúng các đầu vào trên trước khi bấm gộp, giống cách Phase 4 xử lý Sign-off. Mẫu CI `continuum-verify.yml` đã có nhưng chưa bật (Actions tắt). Nghĩa là khi CI tắt, an toàn chỉ bằng người gộp có chạy hay không; điều này đã ghi trong giới hạn của kế hoạch.

**`verify` từ chối những gì ở phần DEV (11 mã luật, nói đơn giản):**
1. `verify/no-feature`: PR có sửa code nhưng nhánh không phải `dev/<feature>` của một feature có thật (trừ đường dẫn được miễn trong config tin cậy).
2. `verify/not-handed-off`: DEV làm trên một Contract Version không có trên nhánh chính, hoặc file khác với bản trên nhánh chính (tức chưa qua handoff hoặc bị sửa); hoặc PR từ `dev/<feature>` sửa thư mục của một tính năng chưa hề có trên nhánh chính.
3. `verify/stale-contract`: nhánh chính đã có phiên bản Contract mới hơn mà so với bản DEV đang dùng là một Change; DEV chạy `continuum dev resume`, lập lại kế hoạch và qua lại các Gate.
4. `verify/escalation-open`: còn một Escalation đang mở, hoặc ghi "đã trả lời" nhưng không có Decision nào trả lời nó.
5. `verify/plan-uncovered`: kế hoạch bỏ sót AC, trỏ AC không có, có phase rỗng hoặc trùng.
6. `verify/gate-missing`: Workflow chưa tới `finish`, hoặc có phase chưa có Gate qua sau lần trượt cuối, hoặc thiếu kiểm tra thêm của tổ chức hay bước duyệt kế hoạch mà config tin cậy đòi.
7. `verify/gate-loosened`: PR có code mà lại nới lỏng config `dev` (tắt duyệt kế hoạch, bỏ kiểm tra thêm, bỏ một Tester, đổi thư mục test hay đường dẫn miễn).
8. `verify/tester-test-edited`: PR sửa trong thư mục test của Tester mà tác giả không nằm trong danh sách Tester tin cậy.
9. `verify/ci-changed`: PR sửa file CI của Continuum (`.github/workflows/continuum-*.yml` hoặc `.github/continuum/`); phải để PR riêng.
10. `verify/handoff-scope`: PR từ nhánh `ba/<feature>` chạm file ngoài `.continuum/`.
11. `verify/readiness-failed` (thêm ở đợt 6.1): PR của DEV khi cả version DEV đang làm lẫn version mới nhất trên nhánh chính đều trượt Readiness Gate, tính lại từ file trên nhánh chính.

Ngoài mười một luật trên, `verify` dừng với mã 2 trước khi chạy luật nào nếu thấy symlink trong `.continuum/` của base hoặc của nhánh đầu, hoặc file nào không đọc được.

**Các định dạng đã chốt (có schema, có tài liệu trong `docs/formats.md`, có test):**
- **DevPlan** (`dev/plan.yaml`): kế hoạch của DEV cho một Contract Version, chia thành các phase (`P1`, `P2`…), mỗi phase liệt kê các AC nó hoàn thành.
- **GateFindings:** đầu vào của lệnh ghi kết quả Gate: tests của Tester đạt, trượt hay chưa chạy, cùng danh sách phát hiện. Mỗi phát hiện có loại (lệch, câu hỏi, tranh chấp test, kỹ thuật), mức (nghiêm trọng hay nhỏ), ID Contract liên quan và bằng chứng dạng `file:dòng`. Chỉ là đầu vào, không lưu lại.
- **Decision `answers`:** một Decision nay có thể ghi nó trả lời Escalation nào.
- **DEV Steps:** `plan`, `implement`, `escalated`, `finish`, kèm bảng chuyển bước hợp lệ.
- **Config `dev`:** thư mục test của Tester và danh sách Tester, Gate duyệt kế hoạch (tuỳ chọn), kiểm tra thêm của tổ chức, đường dẫn được miễn. Config chỉ thêm được Gate, không bỏ được Gate của Continuum.

**Test đã cho thấy (chỉ nói những gì thấy trong test, chưa chạy trên repo hay host thật):**
- **Plan coverage:** một AC không nằm trong phase nào bị báo `dev/ac-uncovered`, liệt kê theo thứ tự Contract; AC không có trong Contract Version, phase rỗng, phase hoặc AC bị liệt kê hai lần đều bị báo; thông báo chỉ chứa ID, không chứa tiêu đề phase.
- **Định tuyến của Phase Gate:** phát hiện nghiêm trọng về lệch hoặc Decision làm Gate trượt và sinh một bản nháp Escalation gửi BA (mỗi phát hiện một Escalation, theo thứ tự đầu vào, bản nháp hoàn thiện thành Escalation hợp lệ); test của Tester trượt làm Gate trượt nhưng không sinh Escalation; phát hiện nhỏ chỉ được đếm; `not-run` chỉ qua khi thư mục test của Tester còn trống; một ID lạ làm cả đầu vào bị từ chối; ký tự điều khiển và bidi bị escape khi hiện câu hỏi. Quyết định không bao giờ phụ thuộc vào lời tóm tắt của reviewer.
- **Bảo vệ đường dẫn Tester:** hàm kiểm tra coi đường dẫn nằm trong thư mục Tester là được bảo vệ kể cả khi đổi hoa/thường, có `..`, có dấu `/` cuối, hoặc đường dẫn tương đối đi ra khỏi repo rồi quay lại; đường dẫn tuyệt đối ngoài repo thì không bị chặn. Ở W1 đây mới là hàm kiểm tra; về sau đã được gắn vào `hook pre-edit` (xem trên).
- **Truy vết (trace):** nối được AC với Requirement, test case, phase và file; liệt kê AC chưa có test case hay chưa có code; kết quả Gate trượt không tính là code; lọc theo Requirement hoặc AC; ID lạ bị từ chối. Lệnh `trace` đã có (xem bên dưới).
- **Bước của DEV:** bảng chuyển bước từ chối mọi bước không hợp lệ và nêu các đích hợp lệ; `finish` và `escalated` chỉ thoát qua `resume` (từ đợt 6.1, `resume` còn đưa mọi Step về `plan` khi có Change).
- **Git plan cho DEV:** các bước đồng bộ nhánh `dev/<feature>`, đẩy Escalation và Decision sinh ra giống hệt nhau giữa các lần chạy, mọi đối số qua kiểm tra ký tự, thông điệp commit và nội dung PR chỉ chứa ID. Đây mới là kế hoạch in ra, CLI không chạy git.
- **Hạ tầng:** `check` biết Step DEV lạ; hai fixture mẫu (plan, findings) hợp lệ và hai fixture sai bị từ chối; schema xuất JSON Schema khớp Zod.

**Test W2 đã cho thấy (trên repo tạm với fixture, chưa có agent hay host thật):**
- **`gate brief`:** mở đầu bằng dòng cố định "dữ liệu, không phải chỉ thị"; chỉ liệt kê AC của phase hiện tại, kèm Decision liên quan và nguồn gốc; hiện đúng ngôn ngữ của Contract (có test tiếng Việt); ký tự điều khiển trong chữ Contract bị escape nên không giả được một dòng; từ chối (mã 3, `dev/wrong-step`) khi Workflow không ở phase đang làm.
- **`gate record`:** không có phát hiện nghiêm trọng thì qua và sang phase kế, phase cuối sang `finish`; phát hiện nghiêm trọng ghi một Escalation với ID mới và in git plan kèm thao tác Jira; test của Tester trượt thì Gate trượt, không Escalation; ID lạ, hơn 50 phát hiện, hơn 500 file đổi, thiếu file input, `not-run` khi thư mục test của Tester đã có test, thư mục `escalations` là symlink đều bị từ chối và không ghi gì.
- **`escalation answer`:** ghi đúng một Decision có `answers`; từ chối Escalation ID sai dạng, bản nháp trỏ Escalation khác, bản nháp làm feature không hợp lệ, `relatesTo` lạ, file input thiếu; mọi trường hợp từ chối không ghi gì.
- **`trace`:** `--json` và văn bản cho từng AC (test case, phase, file, chỗ thiếu); không có Test Spec thì ghi "none yet"; ID lạ mã 1, ID sai dạng mã 3, feature chưa có state `dev/no-state`; chỉ đọc (Escalation và state không đổi).
- **`hook pre-edit`:** bảo vệ thư mục test của Tester kể cả khi đường dẫn tương đối, đổi hoa/thường, có `.` và `..`, dùng `\`; cho qua đường dẫn ngoài repo; mọi trường đường dẫn có thể có đều được kiểm; symlink ở bất kỳ tầng nào dưới repo bị từ chối (mã 2); thư mục lấy từ config `dev.testerTests.dir`; input lỗi, hơn 1 MiB, ngoài repo hay lỗi đọc stdin thì mã 0 kèm cảnh báo (`verify` mới là chốt chặn chính thức). Đây là test trên lệnh, **chưa phải hook chạy trong Claude Code**.
- **`verify` (kịch bản SC5):** PR sạch của DEV qua; mỗi cách bỏ qua giao thức bị bắt đúng mã luật: phiên bản không có trên base, nhánh đầu sửa phiên bản đã publish, phiên bản mới hơn là Change, Escalation còn mở, Escalation "đã trả lời" chỉ bằng Decision nằm trong nhánh đầu, Phase Gate chưa từng qua, thiếu kiểm tra thêm, config bị nới lỏng, kế hoạch bỏ sót AC, sửa file CI, code từ nhánh không phải `dev/<feature>`, PR của BA chạm code. Một Escalation được Decision trên nhánh chính trả lời thì qua. Nhánh đầu **không** làm một luật tin cậy qua được: danh sách Tester hay đường dẫn miễn chỉ có ở nhánh đầu không có tác dụng, kết quả Gate giả trong nhánh đầu không cứu được một phiên bản không có trên base.
- **`dev start|plan|resume`:** có test luồng đầy đủ trên fixture (`test/cli/dev-workflow.test.ts`), kể cả `dev/escalation-unanswered` khi chưa có Decision trả lời; ghi file qua một lớp ghi riêng có test.

**Chưa chứng minh (cần một người chạy `docs/ba-test/kiem-tra-dev.md`):** skill DEV chạy trong Claude Code thật; hook chặn sửa test của Tester **bắn trong Claude Code thật** (ghi chú nghiên cứu ở `.planning/phases/05-dev-workflow-gates/SPIKES.md`, từ tài liệu); Gate với reviewer ngữ cảnh mới thật; Escalation thật giữa DEV và BA qua hai host; `continuum verify` **trong CI thật** (Actions đang tắt); đường người gộp chạy tay qua worktree base. Phase 5 chưa có kịch bản đầu-cuối nào chạy bằng agent thật; các giới hạn đã chấp nhận ở trên.

### 3.21 Phase 6: Workflow Tester (CLI, skill, Adapter Claude Code và tài liệu đã có và có test; chưa có agent thật nào chạy cả luồng)

Phase 6 (Tester Workflows) đã được founder duyệt kế hoạch ngày 2026-12-01. W1 xong phần nền: các định dạng file và các hàm lõi thuần. W2 xong **các lệnh CLI** gắn lõi đó lại: `tester start|step|spec|status|results|escalate`, `hook pre-read`, hook `pre-edit` mở rộng sang các đường dẫn của Tester, và các luật `verify` cho Tester; W2 đã qua rà soát độc lập (P6-13). W3 xong phần còn lại: skill `continuum-tester` (kèm hai Base Skill `continuum-test-design` và `continuum-test-automate`), phần sửa skill DEV và BA để nhận đường trả Defect và Escalation, `install claude-code --role tester` (thêm hook đọc), tài liệu, ADR-0010, fixture demo `tester-demo` và kịch bản chạy tay `docs/ba-test/kiem-tra-tester.md` (phần A đến E). Mọi lệnh đã được test trên repo tạm với fixture. **Chưa có agent thật nào chạy cả luồng, chưa có hook đọc nào bắn thật trong Claude Code**; vì vậy mọi câu "agent của Tester sẽ làm" bên dưới đều **chưa chứng minh**; phần đã có test được tách riêng. Rà soát cuối (P6-18) đã chạy lại toàn bộ kiểm tra trên master và sửa một lỗi chặn: hook đọc từng chặn chính các file skill đã cài trong `.claude/skills/`, nên agent của Tester không mở được tài liệu tham chiếu của skill; nay đã cho phép thư mục đó.

#### Câu chuyện demo (founder kể được; phần "agent tự chạy" là thiết kế, chưa quan sát được)

Feature demo là `booking-cancel` (dữ liệu tổng hợp, ở `test/fixtures/features/tester-demo/`), với hai lỗi cài sẵn và một chỗ hở yêu cầu: code hoàn tiền theo giá niêm yết thay vì số tiền khách đã trả, một test sai (tìm dấu `$` mà email không có), và một AC đổi ở v2 mà test case chưa theo kịp (`requirement-gap`).

1. **BA publish, Tester bắt đầu bằng một câu.** Sau Handoff, Tester nói với Claude Code "thiết kế test cho booking-cancel". Skill chạy `tester start`, lấy Contract Version mới nhất trên nhánh chính (không đọc state của DEV), đồng bộ nhánh `tester/booking-cancel`. *Đã có test: `tester start` và các lệnh, luật từ chối. Chưa chứng minh: agent thật tự chạy được như thế (kịch bản phần A).*
2. **Tester thiết kế "mù" và tự động hoá trong lúc DEV làm.** Agent của Tester chỉ đọc `.continuum/`, thư mục test của Tester và file cấp cao nhất; `tester spec` chỉ ghi Test Spec khi mọi AC có test case. Sau đó agent viết test cho các case `automated: true`, mỗi tên test nêu `TC-NNN`, rồi đi qua PR riêng của Tester. DEV làm song song trên `dev/booking-cancel`. *Đã có test: độ phủ AC, liên kết test case với file test, `verify` cho PR của Tester, hook đọc trên JSON mẫu. Chưa chứng minh: agent thật thiết kế không mở code, hook bắn thật, hai phiên chạy song song (kịch bản phần A và B). CLI không bao giờ chứng minh được agent không đọc code.*
3. **Phase Gate của DEV chạy test của Tester và bắt lỗi cài sẵn.** Trước mỗi Gate, skill DEV đồng bộ nhánh chính để lấy test của Tester về, chạy chúng; code hoàn tiền sai làm test trượt, `testsPassed: false`, Gate trượt. *Đã có test: `gate record` từ chối `not-run` khi thư mục test của Tester đã có test, và Gate trượt khi test trượt (Phase 5). Chưa chứng minh: một DEV thật đồng bộ và chạy test của Tester ở Gate thật, và bắt được lỗi này (kịch bản phần B4).*
4. **Contract đổi, đúng các test case liên quan bị đánh dấu.** BA publish v2 (AC-02 của REQ-001 từ 24 giờ thành 12 giờ, thêm một AC mới). `tester status` chỉ ra đúng test case của AC bị sửa, và AC mới hiện là chưa có test case; `tester spec` không cho chuyển lên v2 nếu thiếu `--reviewed` nêu đủ các test case bị đánh dấu. *Đã có test (golden trên cặp phiên bản mẫu). Kịch bản phần C chỉ để chạy lại một lần cho pitch.*
5. **Verify ghi kết quả; ba lỗi thành ba Defect đi đúng Role.** Khi PR của DEV đang mở, agent của Tester chạy test và đi các bước thủ công với người, rồi `tester results` ghi một TestRun và một Defect cho mỗi test case trượt. Ba lỗi mẫu: `code-fault` về DEV (PR của DEV trượt `verify/defect-open`, `dev resume` đưa DEV về `implement`), `requirement-gap` về BA (kèm một Escalation gửi BA), `wrong-test` ở lại Tester (không chặn DEV). *Đã có test: định tuyến, `verify` và `dev resume`. Chưa chứng minh: một agent thật chạy các case và phân loại đúng cả ba (kịch bản phần D); CLI chỉ định tuyến theo điều Tester báo.*
6. **Chạy lại thì Defect đóng.** DEV sửa code, BA trả lời Escalation theo đường Phase 5, Tester sửa test sai; chạy lại `tester results` với cả ba case đạt thì ba Defect chuyển `closed`. *Đã có test: một test case đạt đóng Defect đang mở của nó. Chưa chứng minh: vòng ba người, ba phiên thật (kịch bản phần D7).*
7. **Khi CI tắt, người gộp tự chạy `verify`.** Người gộp chạy `continuum verify` từ worktree base với đúng các đầu vào tin cậy (`--branch tester/<feature>`, `--pr-author`), rồi mới chạy lệnh test của Tester (vì lệnh đó chạy code của PR). PR sạch của Tester qua; tác giả không phải Tester hay PR sửa code nguồn trượt `verify/tester-scope`. Mẫu CI vẫn **chưa bật**. *Đã có test: `verify` trên cây fixture. Chưa chứng minh: người gộp thật làm theo hướng dẫn (kịch bản phần E).*

#### Năm tiêu chí thành công của Phase 6

| # | Tiêu chí | Trạng thái |
|---|---|---|
| SC1 | Sau Handoff, Tester tạo Test Spec phủ mọi AC, trong khi DEV làm song song | `tester start` (lấy Contract Version trên nhánh chính, không phụ thuộc state của DEV) và luật độ phủ của `tester spec` (`test-spec/ac-uncovered`, `test-spec/unknown-ac`) **đã chứng minh bằng test**. Agent thật thiết kế không đọc code, hook đọc bắn thật, DEV song song: **chưa chứng minh (cần chạy kiem-tra-tester.md, phần A)** |
| SC2 | Test case tự động hoá thành test chạy được mà Gate của DEV chạy | Liên kết test case với file test (`test-spec/automated-missing`, `test-spec/test-unknown-case`) và việc Gate từ chối `not-run` **đã chứng minh bằng test**. Test do agent viết và chạy ở Gate thật, bắt được lỗi cài sẵn: **chưa chứng minh (cần chạy kiem-tra-tester.md, phần B)** |
| SC3 | Contract Change đánh dấu đúng các test case gắn với AC đã đổi | **Đã chứng minh bằng test** (golden trên cặp phiên bản mẫu, `tester status` và `tester spec --reviewed`). Phần C chỉ chạy lại một lần cho pitch |
| SC4 | Verify ghi kết quả; test case trượt thành Defect gắn AC và về đúng DEV, BA hay Tester | Định tuyến (TestRun, Defect, Escalation cho BA, `verify/defect-open`, `dev resume`, đạt thì đóng Defect) **đã chứng minh bằng test**. Agent thật chạy các case và phân loại đúng: **chưa chứng minh (cần chạy kiem-tra-tester.md, phần D)** |
| SC5 | Skill Tester qua Eval; không test chặn nào có khẳng định do model chấm | Vế Eval: **không làm Eval, ghi là giới hạn**. Vế model chấm: CLI không có SDK LLM (test `deps-allowlist` sẵn có) và `test-spec/model-judged` bắt file test import SDK LLM đã biết **đã chứng minh bằng test**, nhưng chỉ là heuristic. Người gộp chạy `verify` và test của Tester bằng tay khi CI tắt: **chưa chứng minh (cần chạy kiem-tra-tester.md, phần E)** |

Bảng ghi kết quả chạy tay là `docs/validation/phase6-manual-check.md`; hôm nay mọi ô còn trống.

#### Giới hạn đã chấp nhận (nói thẳng khi pitch)

- **CLI không chứng minh được Tester thiết kế mù.** Nó không biết agent đã đọc gì. Skill chỉ yêu cầu; hook đọc trong Claude Code giúp thêm nhưng không thấy `Bash` và bỏ qua khi không đọc được đầu vào; Kiro chỉ có chữ, không có hook. Một Test Spec chép từ code trông giống hệt một Test Spec thiết kế mù. Hook cũng chặn DEV đọc source trong cùng thư mục, nên Tester làm trong một bản clone riêng.
- **Kết quả do Tester báo.** CLI không đọc đầu ra của bộ chạy test. Kết quả và phân loại chỉ định tuyến việc, không bao giờ làm một luật của DEV qua. Phân loại sai thì Defect đến sai Role cho tới khi có người chuyển.
- **Liên kết test case với test là một token chữ** (`TC-NNN`). Một file có thể nêu một case mà không test nó, kể cả chỉ nêu trong chú thích.
- **Kiểm tra "model chấm" là heuristic**: chỉ thấy import SDK LLM đã biết; một test gọi model qua HTTP không bị bắt.
- **Test hộp đen cần một cửa công khai.** Khi không có, skill xin DEV bằng Escalation; thế nào là "công khai" do Tester đánh giá.
- **Test case nhiều AC thì Defect gắn AC đầu tiên.** Một AC chuyển giữa hai Requirement dưới cùng ID không bị đánh dấu. Decision thêm sau phiên bản của Test Spec không đánh dấu test case nào.
- **Test của Tester đến DEV chỉ qua đồng bộ**, trước mỗi Phase Gate; test gộp sau Gate cuối của DEV chỉ được CI hay người gộp chạy.
- **`verify` không chạy test và không đòi một lần chạy Tester đạt để gộp PR của DEV**; chỉ Defect `code-fault` và `requirement-gap` còn mở chặn. Khi CI tắt, người gộp tự chạy test của Tester; bỏ bước đó thì test trượt vẫn có thể được gộp.
- **Tác giả PR là kiểm tra Role.** Commit của DEV đẩy lên `tester/<feature>` được tính là của Tester, và ngược lại; nên bật bảo vệ nhánh.
- **Không có Eval** cho `continuum-tester`, `continuum-test-design`, `continuum-test-automate` và hướng dẫn phân loại; chỉ có luật kiểm skill thường lệ và kịch bản chạy tay.
- **Chữ cho Kiro chưa chạy thật** (không có hook); Jira chỉ phản chiếu và tuỳ chọn; mọi giới hạn của Phase 5 vẫn áp dụng.

#### Lệnh của Tester (đều đã có và có test; CLI không chạy git, không gọi LLM, không chạy test)

- `tester start <feature>`: lấy Contract Version mới nhất trên nhánh chính (không đọc state của DEV) và in kế hoạch đồng bộ nhánh `tester/<feature>`; với `--synced` thì tạo `state/tester.yaml` ở Step `design`. Không có remote `origin` thì ghi ngay và báo rõ.
- `tester step <feature> <step>`: chuyển Step (`design`, `automate`, `verify`, `done`) nếu bước hợp lệ; bước sai bị từ chối kèm các đích hợp lệ. Từ `verify` về `design` cần đồng bộ lại (`--synced`).
- `tester spec <feature> --input <file>`: ghi Test Spec chỉ khi mọi AC có test case và đúng Contract Version, rồi chuyển `design` sang `automate` và in kế hoạch PR của Tester. `--check-tests` kiểm thư mục test của Tester với Test Spec (token `TC-`, heuristic model-judged). `--reviewed TC-…` bắt buộc khi Contract đã đổi: phải nêu mọi test case bị đánh dấu thì Test Spec mới chuyển sang phiên bản mới.
- `tester status <feature>`: chỉ đọc; cho thấy Step, các test case bị đánh dấu bởi Contract Change, AC chưa có test case và Defect đang mở.
- `tester results <feature> --input <file>`: ghi một TestRun, một Defect cho mỗi test case trượt, một Escalation gửi BA cho mỗi `requirement-gap`; chuyển `automate` sang `verify`, ghi kết quả vào state và in kế hoạch PR kèm thao tác Jira.
- `tester escalate <feature>`: `--input` mở một Escalation gửi DEV (ví dụ thiếu chỗ gọi công khai để test hộp đen); `--close <ESC-id>` đóng Escalation do Tester mở.

#### Mỗi loại Defect đi đâu (đã có test; phân loại là do Tester báo)

| Loại Defect | Đến ai | Điều xảy ra |
|---|---|---|
| `code-fault` | DEV | PR của DEV trượt `verify/defect-open` khi Defect còn mở trên nhánh chính; `dev resume` đưa DEV đang ở `finish` quay lại `implement` ở phase hoàn tất AC của Defect (nếu cùng lúc có Change thì DEV về `plan` trên version mới, Defect vẫn mở) |
| `requirement-gap` | BA | Cùng một lệnh `tester results` sinh thêm một Escalation gửi BA gắn với AC; BA trả lời theo đường Escalation của Phase 5; PR của DEV vẫn bị chặn tới khi Defect đóng hoặc Escalation được một Decision trên nhánh chính trả lời |
| `wrong-test` | Tester | Ở lại Tester, không sinh Escalation, **không chặn** PR của DEV; khi Contract đổi làm test case bị đánh dấu và Tester xem lại bằng `--reviewed`, Defect `wrong-test` của test case đó được đóng |

Một test case đạt đóng Defect đang mở của nó. *Chưa chứng minh: một agent thật phân loại đúng; CLI chỉ định tuyến theo điều Tester báo.*

#### `verify` nay từ chối gì cho việc của Tester (đã có test trên cây fixture; `verify` vẫn chỉ đọc, không chạy git, không chạy test)

1. `verify/tester-scope`: PR từ nhánh `tester/<feature>` mà tác giả không nằm trong danh sách Tester tin cậy, hoặc chạm đường dẫn không phải của Tester (code `src/`, file đổi tên từ thư mục Tester ra ngoài, Escalation do DEV mở). Đường dẫn khớp từng byte: khác hoa/thường, `.`, `..`, đoạn rỗng hay `\` đều là ngoài phạm vi. Thư mục Tester chỉ đổi trong config của nhánh đầu thì không có tác dụng.
2. `verify/test-spec-not-ready`: trên PR của Tester, Test Spec trong nhánh đầu không qua kiểm "sẵn sàng" so với bản Contract Version trên nhánh chính (AC chưa phủ, test case tự động hoá không file nào nêu, file test nêu ID lạ, Test Spec ghi sai phiên bản, file test không đọc được vì symlink).
3. `verify/defect-open`: PR của DEV khi nhánh chính còn một Defect `code-fault` hoặc `requirement-gap` đang mở trên một AC của Contract Version DEV đang làm. Defect chỉ đọc từ nhánh chính: đóng hay xoá nó chỉ trong nhánh đầu vẫn trượt; Defect `wrong-test` không chặn; Defect `requirement-gap` được thả khi một Decision trên nhánh chính trả lời Escalation của nó.
4. `verify/tester-test-edited` (mở rộng): ngoài thư mục test, nay còn gồm `test-spec.yaml`, `test-runs/` và `defects/` của mọi feature; tác giả không phải Tester tin cậy thì trượt.
5. `verify/escalation-open` nay cũng áp cho Escalation do Tester mở: chỉ coi là xong khi bản trên nhánh chính đã `closed` hoặc có Decision trên nhánh chính trả lời; bản trong nhánh đầu không được đọc.

*Đã có test:* `test/gate/verify-tester.test.ts` (các luật trên và các cách vòng qua) và `test/criteria/sc4-defect-routing.test.ts` (SC4, qua các lệnh thật trên đĩa, gồm `dev resume` đưa DEV về `implement`). *Chưa chứng minh:* chạy trong CI thật (Actions tắt) hay trên PR thật.

**Khi CI tắt, người gộp tự chạy hai việc** trước khi gộp PR của Tester hoặc của DEV: `continuum verify` từ worktree base với đúng các đầu vào tin cậy (như mục 3.20), rồi lệnh chạy test của Tester (`verify` không chạy test, và lệnh đó chạy code của PR nên chạy sau `verify`). Bỏ bước thứ hai thì một test Tester trượt vẫn có thể được gộp. An toàn khi CI tắt chỉ bằng người gộp có làm hay không. *Chưa chứng minh: người gộp thật làm theo.*

#### "Tester không thấy code": ai làm gì (nói thẳng khi pitch)

| Lớp | Làm được | Không làm được |
|---|---|---|
| CLI | Kiểm Test Spec chỉ so với Contract (ID, độ phủ); kiểm file test có token `TC-` và có import SDK của LLM không | **Không chứng minh được agent đã không đọc code.** Một Test Spec chép từ code trông giống hệt một Test Spec thiết kế mù |
| Skill (`continuum-tester`, `continuum-test-design`; đã viết, chưa có agent thật chạy) | Yêu cầu agent chỉ đọc `.continuum/`, thư mục test của Tester và file cấp cao nhất của repo; thiếu locator thì Escalation cho DEV, không mở code | Không ràng buộc được agent bỏ qua lời yêu cầu |
| `hook pre-read` (lệnh có test; `install claude-code --role tester` thêm vào `.claude/settings.local.json` có test; **chưa bắn thật trong Claude Code**) | Đọc JSON hook từ stdin, từ chối (mã 2) `Read`, `Grep`, `Glob`, `NotebookRead` ngoài `.continuum/`, thư mục test của Tester và file cấp cao nhất; thư mục cấp cao nhất và gốc repo bị chặn; `Grep`/`Glob` không có đường dẫn bị chặn; `..`, symlink ở mọi tầng và `\` đều bị từ chối | **Không bắt được `Bash`** (ví dụ `cat src/x.ts`), không có trên host khác; **cho phép đọc đường dẫn ngoài repo và thư mục skill đã cài `.claude/skills/`**; file `settings.local.json` do người dùng sửa được; đầu vào lỗi, quá 1 MiB hay lỗi đọc stdin thì mã 0 kèm cảnh báo (fail open, `verify` không phải là chốt cho việc đọc) |
| `hook pre-edit` (mở rộng) | Chặn sửa cả `test-spec.yaml`, `test-runs/` và `defects/` của feature, như thư mục test của Tester | Không thấy sửa bằng lệnh shell; `verify/tester-test-edited` là chốt chính |
| Người rà soát | Test Spec và test của Tester đi qua PR riêng của Tester | Chỉ tốt như người rà soát |

Câu pitch trung thực: Tester được giới hạn đọc code bằng skill và hook trong Claude Code; CLI không chứng minh được agent đã không đọc code, và hook không thấy `Bash`. Khi CI tắt, kết quả của Tester và chốt Defect chỉ an toàn bằng thói quen của người gộp PR.

#### Các định dạng đã chốt (có schema, có tài liệu trong `docs/formats.md`, có test)

- **TestRun** (`test-runs/RUN-YYYYMMDD-xxxx.yaml`): một lần chạy; ghi Contract Version, phiên bản của Test Spec, đích `dev/<feature>` ở một commit 40 ký tự hex, và kết quả từng test case (đạt, trượt, bị chặn, chưa chạy; tự động hay thủ công); tối đa 500 kết quả. Loại ID mới `RUN`.
- **TestResultsInput:** đầu vào của lệnh ghi kết quả, kèm Defect do Tester báo cho test case trượt. Chỉ là đầu vào, không lưu lại.
- **Tester Steps:** `design`, `automate`, `verify`, `done`; `check` báo `state/unknown-step` cho Step lạ của mọi Role.
- **Slots mới** `test-design` và `automate`; danh sách Tester vẫn là `dev.testerTests.testers`.
- **Nhánh** `tester/<feature>` cho việc của Tester.
- **Liên kết test case và test:** token `TC-NNN` nguyên văn.

#### Test đã cho thấy (chỉ nói những gì thấy trong test, chưa chạy trên repo hay host thật)

- **Test Spec sẵn sàng:** một AC không test case nào nêu bị báo `test-spec/ac-uncovered`; test case nêu AC không có trong Contract Version bị `test-spec/unknown-ac`; Test Spec ghi sai Contract Version bị `test-spec/wrong-version` và được liệt kê trước. Spec phủ hết, đúng phiên bản thì không có vấn đề.
- **Nối test case với test:** test case tự động hoá mà không file nào nêu bị `test-spec/automated-missing`; test case thủ công không cần file; file nêu một ID `TC-` lạ bị `test-spec/test-unknown-case` (một lần mỗi file và ID); `TC-0010` không được tính là nêu `TC-001`. Kiểm tra heuristic: file test import một SDK của LLM (JS hoặc Python, kể cả `require` và `import()`) bị `test-spec/model-judged`; dòng chú thích hay import tên giống thì không. Đây là **heuristic**, không bắt được mọi cách gọi model.
- **Đã xem lại các test case bị đánh dấu:** `--reviewed` phải nêu mọi test case bị đánh dấu, thiếu thì `test-spec/unreviewed-change`.
- **Contract Change (SC3 golden):** trên cặp phiên bản mẫu, đúng các test case của AC bị sửa và AC bị xoá bị đánh dấu; cùng một phiên bản thì không đánh dấu gì; xác nhận provenance đơn thuần không phải thay đổi, còn xác nhận kèm sửa khác thì là thay đổi; hàm không sửa đầu vào.
- **Quyết định kết quả (`decideTestResults`):** đầu vào đủ thành bản nháp TestRun theo thứ tự của Test Spec, bản hoàn thiện parse được; thiếu test case, test case lạ, báo hai lần, `TC-0010` khác `TC-001`, `failed` không có Defect, Defect trên kết quả đạt, `blocked` không có Escalation hay Escalation không phải của Tester đang mở, và nhánh đích của feature khác đều bị từ chối, mọi lỗi báo cùng lúc và từ chối thì không cấp ID Defect. Mỗi test case trượt ra một Defect theo phân loại; chỉ `requirement-gap` có thêm Escalation gửi BA, gắn với AC; test case nhiều AC thì Defect gắn AC đầu tiên (giới hạn đã biết); một test case đạt đóng Defect đang mở của nó, Defect của feature khác hay đã đóng thì không bị đụng. Chữ do Tester báo là dữ liệu, không đổi quyết định; ký tự điều khiển và bidi bị escape; thông báo từ chối chỉ chứa ID đã qua kiểm schema.
- **Git plan cho Tester:** kế hoạch đồng bộ giống DEV nhưng trên `tester/<feature>` (so với bản golden từng byte); kế hoạch PR chuyển sang nhánh đó, stage các file đã sắp xếp, commit, đẩy và mở PR; file thông điệp chỉ chứa feature và ID; mỗi bản ghi một thao tác Jira theo thứ tự ID; kết quả giống nhau giữa các lần chạy; không bao giờ stage đường dẫn ngoài thư mục của Tester và file Tester của feature; từ chối `..`, dấu gạch đầu và ký tự không an toàn. Đây mới là kế hoạch in ra, CLI không chạy git.
- **Bước của Tester:** bắt đầu ở `design`, bảng chuyển bước có một dòng cho mỗi Step, mọi bước khác bị từ chối kèm các đích hợp lệ; `design` không nhảy thẳng tới `verify` hay `done`.
- **Đọc thư mục test của Tester:** sắp xếp, đường dẫn tương đối repo; thư mục thiếu thì không có file; symlink ở file, thư mục con hay thư mục cha (kể cả bị tráo sau khi liệt kê) bị từ chối; file quá 1 MiB, hay quá 500 file, bị từ chối.
- **Hạ tầng:** `check` báo tên file, feature và ngày của TestRun cùng các tham chiếu treo (Defect, Escalation, test case); schema TestRun và TestResultsInput có test hợp lệ và không hợp lệ, xuất được JSON Schema.

**Test W2 đã cho thấy (trên repo tạm với fixture, chưa có agent hay host thật):**
- **SC3 golden:** `tester status` và `tester spec --reviewed` trên cặp phiên bản mẫu: `status` liệt kê đúng các test case bị đánh dấu và AC chưa phủ, chỉ đọc; Test Spec trên phiên bản mới không có `--reviewed` bị `test-spec/unreviewed-change`, nêu đúng test case bị đánh dấu thì chuyển sang phiên bản mới (`test/cli/tester-workflow.test.ts`, `test/diff/test-impact.test.ts`).
- **SC4 định tuyến:** ba loại Defect đi đúng Role và `verify`, `dev resume` phản ứng như bảng trên (`test/criteria/sc4-defect-routing.test.ts`); `tester results` ghi TestRun, Defect, Escalation cho BA, từ chối ghi qua symlink ở thư mục `defects`, `test-runs`, `escalations` (`test/cli/tester-results.test.ts`).
- **Các cách vòng qua `verify`:** Defect đóng hoặc xoá chỉ trong nhánh đầu, Decision chỉ trong nhánh đầu, Escalation do Tester mở bị đổi nhãn trong nhánh đầu, thư mục Tester đổi chỉ trong config nhánh đầu, đổi tên file ra ngoài thư mục Tester: đều vẫn trượt (`test/gate/verify-tester.test.ts`).
- **Hook:** `hook pre-read` và `hook pre-edit` trên JSON mẫu (`test/cli/hook-pre-read.test.ts`, `test/cli/hook-pre-edit.test.ts`). Đây là test trên lệnh, **chưa phải hook chạy trong Claude Code**.

**Chưa chứng minh:** skill `continuum-tester` và hai Base Skill chạy với agent thật (đã viết, chỉ có test luật kiểm skill); hook đọc **bắn thật trong Claude Code** (Adapter đã ghi hook, có test, chưa chạy thật); một agent thật thiết kế Test Spec mà không đọc code; agent thật viết test có token `TC-` và phân loại Defect đúng; DEV đồng bộ test của Tester và chạy chúng ở Phase Gate với agent thật; `verify` trên PR thật hay trong CI thật; người gộp thật chạy `verify` và lệnh test của Tester; một người thật dùng cả luồng. Kết quả test là do Tester báo, CLI không đọc đầu ra của bộ chạy test. Mọi điều trên chờ một người chạy `docs/ba-test/kiem-tra-tester.md`.

### 3.22 Đợt 6.1: sửa những gì lần chạy thử đầu tiên tìm ra

**Đã thử gì:** một lần chạy thử trên một repo thật (một người đóng cả ba vai BA, DEV, Tester, khoảng 2 giờ) và một luồng mẫu dựng trên máy. Lần thử đi tới Contract Version, kế hoạch của DEV và Test Spec của Tester, và `verify` được chạy bằng tay sau đó trên bản sao; chưa viết code, chưa có Phase Gate, chạy test, Defect hay Sign-off. Vì vậy nó là nguồn tìm lỗi, không phải bằng chứng cho tiêu chí nào.

Code đã sửa nằm trên nhánh chính, có test.

**BA thấy gì:**
- Bản ghi review nay được commit: kế hoạch của `publish` gồm cả `state/review.yaml` và `review/comments.yaml`. Skill BA chạy lại `publish` sau khi ghi (*chưa chứng minh* với agent thật).
- `status` không còn làm BA tưởng Contract đã đổi khi chỉ mới thêm Decision: in `same Contract as v2; 1 Decision not in a version (DEC-…)`. Publish lúc này vẫn ra version mới.
- Skill BA nhắc rằng DEV và Tester chỉ bắt đầu sau khi PR của BA đã được gộp vào nhánh chính (*chưa chứng minh*).

**DEV thấy gì:**
- **Readiness Gate nay chặn việc của DEV.** Trước đây, version trượt Gate vẫn `dev start` được. Nay `dev start` từ chối (`dev/readiness-failed`, không ghi gì) và `verify` làm PR trượt (`verify/readiness-failed`). Cả hai tính lại mỗi lần, không tin kết quả đã lưu. `verify` chỉ trượt khi cả version DEV đang làm lẫn version mới nhất đều trượt, nên một Clarification sửa đúng chỗ sẽ gỡ được. DEV state đã có thì `dev start` vẫn báo lại. Sign-off **không** kiểm ở đây, vẫn thuộc `ready` và `handoff plan`.
- **Change đến lúc đang làm dở:** trước đây `verify` bảo lập lại kế hoạch mà CLI không cho chuyển version. Nay `continuum dev resume` chuyển DEV sang version mới, về `plan`, từ bất kỳ Step nào. DEV phải lập kế hoạch lại và qua lại mọi Gate; kết quả Gate cũ chỉ còn là lịch sử. Version mới cũng phải qua Readiness Gate. Clarification không chuyển ai.
- Decision phân loại chỉ có thể **thêm** việc cho DEV, không bao giờ miễn: BA hạ một Change xuống Clarification thì DEV vẫn lập kế hoạch lại; nâng một Clarification thành Change thì `dev resume` cũng chuyển DEV.
- **`verify` làm trượt PR mà tính năng chưa có trên nhánh chính** (trước đây qua). Áp cho nhánh `dev/<feature>` khi PR sửa thư mục của tính năng đó.
- Lỗi nhỏ đã sửa: đang ở `finish`, Defect còn nằm trên nhánh chính thì `dev resume` in kế hoạch đồng bộ thay vì từ chối; help của `dev plan` nêu đủ bốn khoá của file kế hoạch; `trace` chạy được khi chưa có DEV state.

**Tester thấy gì:**
- `status` không còn đếm là "open" một Escalation do Tester mở mà BA đã trả lời (giống cách `verify` hiểu). Skill Tester tự đóng nó sau lần chạy đạt (*chưa chứng minh*).
- `tester start` (và `dev start`) tạo sẵn thư mục làm việc `.continuum/.work/`, kể cả trên bản clone mới.
- Skill thiết kế test đọc manifest và README ở gốc repo để biết repo có gì; case giao diện trên repo chỉ có backend không còn được đánh dấu tự động (*chưa chứng minh*).

**Thay đổi trong skill chỉ mới là chữ.** Ngoài các điểm trên, skill DEV và Tester cấm merge hay tạo nhánh từ `ba/<feature>`, và skill DEV biết làm gì khi có version mới hoặc khi gặp `dev/readiness-failed`. Tất cả **chưa chứng minh** bằng agent thật; kịch bản chạy tay đã thêm dòng kiểm.

**Giới hạn đã biết (nói thẳng khi pitch):**
- **Chỉ GitHub.** Kế hoạch và skill gọi `gh`. Với GitLab hay remote thường, người phải tự mở, gộp request và tự chạy `verify`.
- **Chưa có project test .NET.** Thư mục test của Tester là thư mục thường; repo .NET phải tự dựng project test rồi trỏ `dev.testerTests.dir` vào, cách này chưa thử.
- CLI không chạy git nên không tự thấy một nhánh đã merge `ba/<feature>`; PR của DEV bị bắt ở `verify`.
- `verify/not-handed-off` cho tính năng chưa có dựa vào tên nhánh `dev/<feature>`.
- `tester start` không kiểm Readiness Gate.
- Hook đọc của Tester chỉ canh đúng checkout đã cài nó, và chỉ là lớp phản hồi sớm.
- Bình luận đã kéo về chỉ được commit ở lần chạy kế hoạch `publish` tiếp theo.
- Repo đang có việc DEV dở trên một version trượt Gate sẽ bị chặn cho tới khi BA publish một version đạt.
- Một số bất tiện khác ghi nhận ở lần thử chưa được sửa trong đợt này.

## 4. Demo được ngay

Chạy trong một thư mục tạm (không chạy trong repo Continuum, vì `init` sẽ tạo `.continuum/` ở thư mục hiện tại). `REPO` là đường dẫn tới repo Continuum.

```sh
REPO=~/Projects/SolidForge/continuum
mkdir /tmp/demo && cd /tmp/demo && git init -q .
continuum() { "$REPO/node_modules/.bin/tsx" "$REPO/src/cli/bin.ts" "$@"; }

continuum init --feature dat-phong
continuum check
```

Kết quả thật (rút gọn):

```text
created .continuum/config.yaml
created .continuum/features/dat-phong/contract.yaml
.continuum/features/dat-phong/contract.yaml:5:1 gate/requirement-coverage: dat-phong: Contract has no Requirement
1 feature checked: 1 problem
```

`check` thoát với mã 1: Contract khung rỗng không qua Readiness Gate.

Bây giờ cố ý làm hỏng file: thêm một Requirement có priority `P9` (chỉ có P1, P2, P3).

```yaml
requirements:
  - id: REQ-001
    kind: story
    priority: P9
    provenance: stated
    acceptanceCriteria: []
```

```text
$ continuum check          (thoát với mã 2; thêm --json cho agent hoặc CI)
.continuum/features/dat-phong/contract.yaml:8:15 schema/invalid: requirements[0].priority: Invalid option: expected one of "P1"|"P2"|"P3"
1 feature checked: 1 problem
```

Điểm để nói khi demo: lỗi chỉ đúng dòng 8, cột 15. File hỏng (mã 2) được báo trước; Readiness Gate (mã 1) chỉ chạy khi file hợp lệ.

### Readiness Gate trên tài liệu thật (đã ẩn danh)

Copy bản as-found của fixture directory-search vào repo demo (`init --feature directory-search`, rồi chép `test/fixtures/features/directory-search/as-found/contract.yaml` đè lên `contract.yaml`):

```sh
continuum check directory-search      # mã 1
```

```text
.../contract.yaml:15:5 gate/provenance: REQ-001: still ai-inferred, needs BA confirmation
.../contract.yaml:28:9 gate/field-complete: REQ-001.FLD-01: needs default
.../contract.yaml:730:5 gate/message-refs: MSG-011: no acceptance criterion refers to it
.../contract.yaml:769:5 gate/open-questions: OQ-001: unresolved question, needs resolvedBy
... (tổng 53 dòng)
1 feature checked: 53 problems
```

### Publish và bất biến

Trên `dat-phong` ở trạng thái khung ban đầu (file hợp lệ, còn 1 finding của Gate):

```sh
continuum publish dat-phong   # published v1 (sha256:02b58b0e…, readiness: 1 finding)   mã 0
continuum publish dat-phong   # nothing to publish: draft equals v1                    mã 0
# sửa title trong contract.yaml (hash v2 tuỳ thuộc nội dung sửa)
continuum publish dat-phong   # published v2 (sha256:…, readiness: 1 finding)          mã 0
# sửa tay title trong versions/v1.yaml (không sửa dòng contentHash)
continuum check dat-phong     # mã 2
```

```text
.continuum/features/dat-phong/versions/v1.yaml:3:14 version/hash-mismatch: Contract Version v1 was modified after publishing
1 feature checked: 1 problem
```

Điểm để nói: publish không đòi Gate pass (kết quả được ghi lại trong version) và sau dòng `published vN` nay in thêm một khối `git plan` để agent chạy git an toàn, nhưng không ai sửa lén được một version đã publish.

### Hai phiên bản liên tiếp: `diff`, `status`, `schema export`

Dùng fixture đặt phòng họp đã ẩn danh (`test/fixtures/features/room-booking-series/`). Trong repo demo mới (`init --feature room-booking-series`), chép `v1.contract.yaml` đè lên `contract.yaml`, rồi:

```text
$ continuum publish room-booking-series
published v1 (sha256:43d76b13…, readiness: 10 findings)
# chép v2.contract.yaml đè lên contract.yaml
$ continuum diff room-booking-series v1
room-booking-series: v1 → draft
MSG-010 modified [text] → change
MSG-017 added → change
OQ-002 added → clarification
REQ-001.AC-01 modified [state] → change
REQ-001.AC-02 modified [condition] → change
... (tổng 30 mục)
REQ-006.AC-01 modified [response] → change
SUP-001 modified [ref] → clarification
overall: change
```

```text
$ continuum publish room-booking-series
published v2 (sha256:6660eeca…, readiness: 13 findings)
git plan (the BA Workflow Skill runs it; continuum never runs git):
  written by continuum: .git/continuum/commit-message.txt
  ...
$ continuum publish room-booking-series
nothing to publish: draft equals v2          (mã 0)
$ continuum status room-booking-series
room-booking-series
  latest version: v2 (sha256:6660eeca…)
  draft: same as v2
  Readiness Gate on v2: 13 findings (recorded at publish: 13 findings)
  Readiness Gate on draft: 13 findings
  Contract Ready: no
    - Readiness Gate fails on v2: 13 findings
    - no Required Reviewers configured
    - a Sign-off counts only when `continuum ready --evidence` verifies it on the Review Surface
  open: 4 Open Questions, 0 Escalations, 0 Defects
  current Step: BA publish, DEV —, Tester —
```

```text
$ continuum schema export --out schemas
$ ls schemas
comment-ledger.schema.json  contract-version.schema.json  contract.schema.json
config.schema.json          decision.schema.json          defect.schema.json
dev-plan.schema.json        escalation.schema.json        gate-findings.schema.json
git-plan.schema.json        review-state.schema.json      signoff-record.schema.json
test-results-input.schema.json  test-run.schema.json      test-spec.schema.json
workflow-state.schema.json
```

(Hash rút gọn; `ls` thật in mỗi file một dòng.) Điểm để nói: `diff` nêu từng mục theo ID và phần đã đổi, và đây là thay đổi lớn (`overall: change`) nên cần Sign-off mới. `status` tự tính lại Gate chứ không tin file, và nói thẳng vì sao chưa Ready. Chạy `status` lại ở máy khác hay sau khi xoá HOME cho kết quả y hệt (SC4).

### 4b. Demo DEV / Tester và đa host chạy được hôm nay

Chép fixture `tester-demo` vào thư mục tạm (không chạy trong repo Continuum):

```sh
REPO=~/Projects/SolidForge/continuum
rm -rf /tmp/demo-tester && mkdir /tmp/demo-tester
cp -r "$REPO/test/fixtures/features/tester-demo/repo/." /tmp/demo-tester/
cd /tmp/demo-tester && git init -q .
continuum() { "$REPO/node_modules/.bin/tsx" "$REPO/src/cli/bin.ts" "$@"; }

continuum tester status booking-cancel
```

```text
Tester Step: verify on Contract Version v1
Test Spec: v1 (latest Contract Version: v2)
Flagged cases (1):
  TC-002: REQ-001.AC-02 (modified)
Uncovered ACs (1): REQ-002.AC-02
Open Defects (3):
  DEF-20261201-513b: code-fault, TC-001 (REQ-001.AC-01)
  DEF-20261201-8ca7: requirement-gap, TC-002 (REQ-001.AC-02)
  DEF-20261201-e87f: wrong-test, TC-003 (REQ-002.AC-01)
```

- **Hook đọc chặn Tester đọc code nguồn** (trả mã 2 với `hook/read-outside`):

```sh
echo "{\"tool_name\":\"Read\",\"tool_input\":{\"file_path\":\"$PWD/src/booking/cancel.ts\"},\"cwd\":\"$PWD\"}" \
  | continuum hook pre-read --host claude-code
```

```text
hook/read-outside: /tmp/demo-tester/src/booking/cancel.ts is outside .continuum/, tests/continuum/, the installed skills and the top-level files. A Tester designs from the Contract and does not read the code; read only those, or ask DEV by Escalation.
```

- **Cài lên hai host và xem Slot:** `continuum install claude-code --role tester` ghi `.claude/settings.local.json` với hook `Read|Grep|Glob|NotebookRead` → `continuum hook pre-read --host claude-code` và chép 10 skill vào `.claude/skills/`. `continuum install kiro` chép 10 skill vào `.kiro/skills/`. `continuum slots` in 7 Slot (`elicit`, `decompose`, `resolve-review`, `plan`, `implement`, `test-design`, `automate`).

**Không nên demo hôm nay (chưa ai thấy chạy thật):**
- Bất kỳ việc gì trên Confluence, Jira hay Word thật (Phase 4 SC1, SC2, SC5, SC6), và một Contract đạt Contract Ready thật.
- Agent DEV tự chạy qua các Gate, reviewer bắt lỗi cài sẵn, Escalation hai người (Phase 5 SC1 đến SC4).
- Agent Tester thiết kế mù, hook bắn thật trong Claude Code, phân loại Defect (Phase 6 SC1, SC2, SC4).
- Bất kỳ việc gì trong Kiro (Phase 3 SC1, SC2), và Codex hay Antigravity.
- CI hay `continuum verify` trong GitHub Actions (Actions tắt, chưa từng chạy).
- Điểm Eval của skill (chưa có lần chạy tính điểm nào) và binary trên Windows hay Linux.

## 5. Con số

| Chỉ số | Giá trị | Nguồn |
|---|---|---|
| Số test | 4.531 test (4.530 pass, 1 bỏ qua có chủ đích; sau đợt sửa 6.1, trên nhánh chính) | `vitest run --coverage` |
| Độ phủ | 98,05% dòng, 92,57% nhánh (cùng lần chạy trên) | `vitest run --coverage` |
| Skill BA | 4 (1 Workflow Skill và 3 Base Skill), nhúng trong binary | `skills/`, `NOTICE` |
| Skill DEV | 3 (`continuum-dev` và 2 Base Skill `continuum-plan`, `continuum-implement`), nhúng trong binary; chưa có Eval (founder bỏ Eval ở Phase 5) | `skills/` |
| Skill Tester | 3 (`continuum-tester` và 2 Base Skill `continuum-test-design`, `continuum-test-automate`), nhúng trong binary; không có Eval (founder bỏ Eval ở Phase 6) | `skills/` |
| Phase 6: tiêu chí đã chứng minh bằng test | SC3 và phần định tuyến của SC4 (cùng phần cơ chế của SC1, SC2, SC5); phần cần agent hay người thật của SC1, SC2, SC4 **chưa chứng minh**, chờ `docs/ba-test/kiem-tra-tester.md`; vế Eval của SC5 không làm | `test/diff/test-impact.test.ts`, `test/gate/test-results.test.ts`, `test/cli/tester-results.test.ts`, `test/gate/verify-tester.test.ts`, `test/fixtures/features/tester-demo.test.ts` |
| Phase 5: tiêu chí đã chứng minh bằng test | SC5, SC6, SC7 (và phần cơ chế của SC1 đến SC4); phần cần agent hay người thật của SC1 đến SC4 **chưa chứng minh**, chờ `docs/ba-test/kiem-tra-dev.md` | `test/criteria/sc5-verify.test.ts`, `test/cli/escalation-trace.test.ts`, `test/cli/dev-workflow.test.ts`, `test/gate/rules/plan-coverage.test.ts` |
| Bộ Eval Base Skill (đã dựng, chưa chạy trên skill thật) | Elicit 12/12, Decompose 18/18, Resolve Review 7/7 mẫu cho kết quả như mong đợi | `docs/validation/eval-*.md` |
| Độ dài hàm | Không hàm nào quá 50 dòng | Kiểm toán đóng Phase 1, `.planning/phases/01-protocol-cli-core/PLAN.md` |
| Định dạng file có schema | 16 (Phase 6 thêm TestRun và TestResultsInput) | `src/schemas/registry.ts` |
| Luật Readiness Gate | 7 (thêm `gate/tie-breaker` REV-06; đúng 53 chỗ hở trên bản as-found, 0 trên bản resolved) | `src/gate/readiness.ts`, `test/gate/readiness.test.ts` |
| Mã luật `verify` | 14 (10 luật Phase 5 + 3 luật Phase 6 + 1 luật đợt 6.1) | `src/gate/verify.ts`, `src/gate/verify-rules/` |
| Tài liệu BA thật đã phân tích | 6 | Mục 2 |
| Fixture dựng từ tài liệu thật (đã ẩn danh) | 2 (một tính năng đầy đủ; một cặp hai phiên bản liên tiếp) | `test/fixtures/features/` |
| Dependency lúc chạy | 4 (`commander`, `docx`, `yaml`, `zod`) | `package.json`, `test/deps-allowlist.test.ts` |
| Lệnh CLI | 23 lệnh cấp đầu (`init`, `start`, `step`, `check`, `publish`, `review`, `ready`, `handoff`, `jira`, `status`, `diff`, `decision`, `slots`, `install`, `export`, `schema`, của Phase 5: `dev`, `gate`, `escalation`, `verify`, `trace`, `hook`, và của Phase 6: `tester`) | `continuum --help`, `src/cli/main.ts` |
| Phase 1: tiêu chí đã chứng minh | SC1 (3/3 lần agent thật bắt 8/8 chỗ lệch theo ID); SC2, SC3, SC4, SC5 bằng test; SC6 khớp 30/30 mục và phần đã đổi (kết quả khớp bản nháp, chờ BA) | `docs/validation/criterion-1.md`, `test/criteria/` |
| Phase 3: tiêu chí đã chứng minh | SC3, SC4 (Host Switch trên repo git thật) bằng test; SC1, SC2 **chưa chứng minh**, chờ `docs/ba-test/kiem-tra-kiro.md` | `test/criteria/sc3-derived-spec.test.ts`, `test/criteria/host-switch.test.ts` |
| Phase 4: tiêu chí đã chứng minh | SC3 (Sign-off giả bị từ chối), SC4 (góp ý mâu thuẫn chưa Ready) bằng test; SC1, SC2, SC5, SC6 **chưa chứng minh**, chờ `docs/ba-test/kiem-tra-review.md` | `test/ready/`, `test/review/` |

## 6. Đang làm / sắp có

**Phase 1 (code đã xong).** Mọi lệnh, Gate, `--help` và tài liệu đặc tả đã có (mục 3.5, 3.6, 3.9 đến 3.13). **SC1 đã đạt ngày 2026-11-30** (mục 3.14). Còn Partial: SC6 (BA xác nhận đáp án) và Sign-off xác minh (nằm ở Phase 4); số yêu cầu Done/Partial chi tiết xem bảng truy vết trong `.planning/REQUIREMENTS.md`. Đang chờ:
- **Gửi bộ câu hỏi cho BA:** 18 câu, đã soạn xong, chờ gửi. Gồm 11 câu về phân loại Change / Clarification (cùng email MSG-003 ở mục 3.5) và 7 câu về mẫu câu tiếng Việt cho acceptance criterion. Khi BA trả lời, đáp án SC6 chuyển từ bản nháp sang xác nhận và bài test so khớp kết quả hết bị bỏ qua.
- **BA duyệt nhãn tiếng Việt** (từ khoá EARS, ví dụ pattern `optional`); nằm trong 7 câu về mẫu câu ở trên.
- **CI chưa từng chạy:** ma trận CI (kể cả bước build binary) mới là cấu hình. Repo đã có remote GitHub riêng tư, nhưng founder chọn tắt Actions nên chưa có lần chạy nào.

**Trạng thái các Phase (tính đến 2026-12-31):**

| Phase | Code trên `master` | Đã chứng minh | Chưa chứng minh | Kịch bản cần chạy |
|---|---|---|---|---|
| 1 — Protocol & CLI Core | Xong | SC1 (agent thật 3/3), SC2–SC5 (test), SC6 phần mục đổi | SC6 đáp án xác nhận từ BA | Gửi bộ 18 câu hỏi cho BA |
| 2 — BA Workflow | Xong (`813b537`) | 4 spike W0, dry-run SC1/SC2/SC4/SC5, kit chấm 171 mẫu | Điểm Eval trên skill thật (W4 đã dừng theo quyết định của founder để BA thật thử skill) | `docs/ba-test/huong-dan-test.md` |
| 3 — Kiro Adapter | Xong | SC3, SC4 (Host Switch trên repo git thật) | SC1, SC2 chạy thật trong Kiro | `docs/ba-test/kiem-tra-kiro.md` |
| 4 — Review, Sign-off, Handoff | Xong (đã gộp) | SC3 (chống giả Sign-off), SC4 (góp ý mâu thuẫn) | SC1, SC2, SC5, SC6 trên Confluence, Jira, Word thật | `docs/ba-test/kiem-tra-review.md` |
| 5 — DEV Workflow & Gates | Xong (đã gộp `f9b9e4f`, P5-21 xong) | SC5, SC6, SC7 và cơ chế SC1–SC4 | Agent thật, hook bắn thật, reviewer bắt lỗi cài sẵn, Escalation 2 người, CI thật | `docs/ba-test/kiem-tra-dev.md` |
| 6 — Tester Workflow | Xong (đã gộp `d6b9074`, P6-18 xong) | SC3 và định tuyến SC4, cơ chế SC1/SC2/SC5 | Agent thật thiết kế mù, hook đọc bắn thật, chạy test ở Gate thật, CI thật | `docs/ba-test/kiem-tra-tester.md` |
| 6.1 — Sửa lỗi sau lần chạy thử | Xong | Các sửa ở CLI (test) | Các thay đổi trong skill với agent thật | Dòng mới trong `kiem-tra-review.md`, `kiem-tra-dev.md`, `kiem-tra-tester.md` |
| 7 — Codex, Antigravity & E2E V1 | Chưa làm | — | Toàn bộ | Chờ sau khi chạy tay Phase 3–6 |

**Chưa có, nói thẳng khi pitch:**
- BA Workflow mới có trên Claude Code và Kiro (skill): chưa có BA thật nào dùng đầu-cuối.
- Chưa có Eval tính điểm nào trên skill thật; các lần chạy BA mô phỏng (W4) **đã dừng** theo quyết định của founder để chuyển sang cho BA thật thử skill (`docs/ba-test/huong-dan-test.md`).
- DEV Workflow và Tester Workflow đã có code, skill và Adapter Claude Code (mục 3.20, 3.21), nhưng chưa có agent thật nào chạy cả luồng (lần thử ở mục 3.22 chưa đi tới code); chưa có Adapter hoàn chỉnh cho Kiro (thiếu hook), Codex hay Antigravity.
- Chưa chạy trên Confluence, Jira hay Word thật (code Phase 4 đã có, mục 3.19); chưa có Sign-off thật và chưa có version nào đạt Contract Ready trong thực tế.
- Đáp án phân loại SC6 vẫn là bản nháp, chờ BA trả lời.
- SC1 mới đạt trên một module và một Contract, với model Sonnet trong Claude Code; chưa thử trên host khác hay codebase thật của đội.
- Chưa có đội nào dùng Continuum trong dự án thật.

## 7. Câu hỏi hay gặp

**Dữ liệu có rời khỏi ngân hàng không?**
Continuum không thêm đích đến nào. CLI không gọi LLM và không có server của Continuum; trạng thái là file trong repo (ADR-0001, `PROJECT.md`). Phần AI chạy trong agent mà đội đã được phép dùng, trên token của chính họ. Hiện CLI cũng chưa gọi Confluence hay Jira.

**Dùng được với AI agent nào?**
V1 nhắm tới Claude Code, Kiro, Codex và Antigravity, theo thứ tự xây Claude Code, Kiro, Codex, Antigravity. Lõi dùng chung chỉ dựa vào `SKILL.md`, `AGENTS.md`, lệnh shell và file trong repo. Hôm nay: Claude Code đã có 10 skill, hook (`--role dev`, `--role tester`) và subagent reviewer; Kiro đã có `install kiro` (10 skill) và `export kiro-spec`, nhưng chưa có hook và chưa chạy thử trong Kiro; Codex và Antigravity chưa làm (Phase 7). Hướng dẫn cài xem `docs/setup/atlassian.md`, `dev.md`, `tester.md`.

**Sao không chỉ viết một `CLAUDE.md` và prompt tốt?**
Prompt không chặn được gì. Continuum có Readiness Gate và Phase Gate máy quyết, Contract Version bất biến kèm hash, `verify` chỉ tin nhánh base, và Sign-off không tự ghi trong repo được. Bằng chứng: SC1 (3/3 lần agent tìm đủ 8/8 chỗ lệch theo đúng ID Contract).

**Vì sao chỉ tập trung 3 Role (BA, DEV, Tester) — Wedge là gì?**
Wedge của V1 là đúng 3 Role trên để giữ phạm vi hẹp, đo tiến độ bằng những gì các Gate bắt được và các kịch bản end-to-end đạt, không dàn trải sang PM, Ops hay nhiều tích hợp sớm.

**BA không dùng git thì sao?**
Mục tiêu của Phase 2 là BA làm việc trong agent và không gõ lệnh git nào; agent lo phần đó. Thiết kế đã được duyệt, spike cho thấy `gh` chạy được trong sandbox, phần CLI tạo git plan an toàn đã có (mục 3.15), và skill `continuum-ba` đã viết để thực hiện các plan đó, kể cả xử lý xung đột khi gộp (mục 3.16). Đã có một lần chạy thử SC4 (Start, Publish, Update) trên repo sandbox GitHub riêng tư thật (không tính điểm); nhưng chưa có lần chạy đầu-cuối nào với BA thật, nên đây vẫn chưa được chứng minh.

**Tester đã dùng được chưa?**
Chưa chạy trọn luồng thật. Lần chạy thử ở mục 3.22 mới đi tới Test Spec, chưa chạy test hay ghi Defect. Phase 6 đã có code và tài liệu (mục 3.21): định dạng, các lệnh `tester start|step|spec|status|results|escalate`, luật `verify` cho PR của Tester và Defect còn mở, `hook pre-read`, skill `continuum-tester` cùng hai Base Skill, và `install claude-code --role tester`; phần cơ chế có test trên repo tạm. Chưa có agent thật nào chạy cả luồng, nên mọi điều cần agent hay host thật đều chưa chứng minh (chờ `docs/ba-test/kiem-tra-tester.md`); hook không bắt được `Bash`, và không có Eval cho skill Tester.

**CI tắt thì sao? Có chạy trên Confluence Cloud, Windows/Linux không?**
Khi CI tắt (hiện GitHub Actions đang tắt), người gộp PR tự chạy `continuum verify` từ một worktree base và tự chạy lệnh test của Tester trước khi gộp; an toàn khi đó phụ thuộc vào thói quen của người gộp. Review Surface hiện chỉ hỗ trợ Confluence/Jira **Data Center** (Cloud làm sau). Binary mới được build và chạy thử trên macOS Apple Silicon; Windows và Linux chưa kiểm vì CI chưa chạy.

**Mỗi Gate tốn bao nhiêu token? Đã có đội nào dùng thật chưa?**
Chi phí token của từng Gate chưa đo (phần A8 của `docs/ba-test/kiem-tra-dev.md` sẽ đo; riêng SC1 tốn khoảng $0,3 mỗi lần chạy trên một module). Chưa có đội nào dùng thật ngoài nội bộ thử nghiệm.

**Sao không dùng luôn Jira/Confluence?**
Hai công cụ đó không kiểm tra được hình thức của yêu cầu hay đối chiếu code với từng AC. Continuum giữ nội dung Contract chỉ ở repo (ADR-0002); Confluence là nơi đọc, comment và Sign-off, còn Jira chỉ nhận thông báo một chiều. Không đồng bộ hai chiều.

**Sign-off được chứng minh thế nào?**
File Sign-off trong repo chỉ là bản sao và luôn ở trạng thái `unverified`, nên agent không thể tự ghi một Sign-off để Contract thành Ready (đã có trong schema và test); `check` còn bắt record trỏ vào version không tồn tại hoặc sai hash. Code xác nhận thật (`continuum ready --evidence` đọc bằng chứng từ Confluence Data Center) đã có ở Phase 4 (mục 3.19, có test chống giả Sign-off SC3); điều chưa có là một lần chạy trên Confluence thật. Mọi Sign-off gắn với một Contract Version cụ thể và content hash của nó.

**AI có tự đánh dấu Ready hay tự hạ Change thành Clarification được không?**
Không. Với Ready: `status` tính lại Gate từ snapshot chứ không đọc kết quả đã lưu; Ready đòi Sign-off đã xác minh, mà file Sign-off trong repo luôn là `unverified` và test `verified-signoff-guard` chặn mọi code trong `src/` tạo hay ép kiểu ra Sign-off xác minh. Với phân loại: mặc định là danh sách cho phép, mọi thứ ngoài đó là Change; Decision phân loại do AI suy ra không có hiệu lực (`classification/ai-inferred`); `createdAt` phải cùng ngày với ID nên không ghi lùi ngày để thắng thứ tự; hai Decision cùng thời điểm là lỗi và mục tính là Change. Giới hạn nói thẳng: thứ tự theo `createdAt` là timestamp trong file.

## 8. Nhật ký cập nhật

- 2026-11-29 — Wave 1–3: có định dạng Contract (Requirement, AC dạng phần EARS, Field, Message, Open Question, Supporting material, provenance), Decision, Escalation, Defect, Test Spec, Sign-off record, Workflow state, Contract Version và content hash; lệnh `init` và `check` (lỗi `file:dòng:cột`, kiểm tra toàn vẹn, `--json`); hiển thị AC tiếng Việt và tiếng Anh; 2 fixture ẩn danh dựng từ tài liệu thật. 1161 test pass, độ phủ 99,55% câu lệnh.
- 2026-11-29 — Wave 4: Readiness Gate với 6 luật trong `check` (SC2: đúng 53 chỗ hở trên tài liệu directory-search bản as-found, 0 trên bản resolved; Contract rỗng không còn qua; Decision do AI suy ra không đóng được Open Question); lệnh `publish` tạo Contract Version bất biến, từ chối khi không đổi, hai publish đồng thời không ghi đè nhau, `check` bắt mọi sửa sau publish và Sign-off record sai version hoặc sai hash (SC3); escape ký tự điều khiển ở đầu ra, `init` và `publish` không ghi qua symlink. 1286 test pass, độ phủ 99,83% câu lệnh.
- 2026-11-30 — Wave 5: lệnh `status` (Gate tính lại trên version mới nhất và draft, Contract Ready kèm lý do, mục còn mở, Step của từng Role); Contract Ready đòi Sign-off xác minh, có test chặn giả mạo, Clarification kế thừa Ready; lệnh `diff` phân loại Change / Clarification, có Decision phân loại và các chốt chống giả mạo (SC6: 30/30 mục và phần đã đổi khớp, kết quả khớp bản nháp, chờ BA); `publish` ghi Gate vào `state/ba.yaml`, publish không đổi thoát mã 0 (SC4: xoá HOME/XDG/TMP cho đầu ra giống hệt, cả trên binary native trong CI); `schema export` cho 9 định dạng (SC5: Ajv khớp Zod, binary Bun và Node giống từng byte). 1653 test pass, 1 bỏ qua có chủ đích, độ phủ 99,79% câu lệnh.
- 2026-11-30 — Đóng Phase 1: `--help` cho cả 6 lệnh (root help có mã thoát 0 đến 4 và phong bì `--json`); `docs/formats.md` (9 định dạng, EARS, hash, mã luật, Change / Clarification, có test giữ khớp code); `docs/restructuring-rules.md` cho BA Base Skill ở Phase 2; quy trình kiểm tay SC1 với bộ kit riêng; Readiness Gate bắt được lỗ hổng thật (email nhắc MSG-003 thiếu tiêu đề và nội dung), nay là câu hỏi gửi BA; truy vết 9/12 yêu cầu Done, 3 Partial. 1683 test pass, 1 bỏ qua có chủ đích, độ phủ 99,79% câu lệnh, không hàm nào quá 50 dòng. Chưa có lần chạy CI nào vì repo chưa có remote.
- 2026-11-30 — SC1 đạt: 3 phiên Claude Code mới, cô lập (Sonnet), mỗi phiên chỉ nhận Contract, Decision và một module; cả 3 lần bắt đủ 8/8 chỗ lệch kèm đúng ID Contract, không bịa ID, không báo nhầm mồi nhử, 5/5 câu hỏi về Contract đúng; founder ký rà soát đáp án; khoảng 1 phút và $0,3 mỗi lần. Hai vòng trước không được tính (sửa prompt và bộ chấm sau khi chạy; một lần dùng ID viết tắt), và một reviewer độc lập đã đóng 3 cách qua mặt bộ chấm trước vòng tính điểm. Phương pháp mới: operator agent chạy phiên headless cô lập (Method note trong `docs/validation/criterion-1.md`). Repo có remote GitHub riêng tư, Actions tắt nên CI vẫn chưa từng chạy. Bộ câu hỏi gửi BA nay có 18 câu (11 phân loại thay đổi, 7 mẫu câu tiếng Việt), chờ gửi. SC6 vẫn Partial; Phase 2 (BA Workflow) chưa bắt đầu.
- 2026-11-30 — Phase 2 lên kế hoạch và 4 spike W0 xong (chưa có code BA Workflow): kế hoạch 37 task, các wave W0 đến W4, founder duyệt 34 quyết định ở GATE 1. Thiết kế chính: CLI không chạy git mà tạo git plan cho agent thực hiện (ADR-0007); Elicit viết nháp trước và hỏi tối đa khoảng 5 câu kèm đề xuất; ba Slot thay được (Elicit, Decompose, Resolve Review), SC5 sẽ thử thay bằng GitHub Spec Kit; mỗi Base Skill được đánh giá trên tài liệu BA thật trong phiên cô lập, founder ký đáp án; repo sandbox riêng tư làm remote thật cho bài test end-to-end. Spike: dòng chỉ đường trong khối `AGENTS.md` kích hoạt skill 5/5 lần (không có dòng đó là 0 lần; `AGENTS.md` được nạp 10/10 khi không có `CLAUDE.md`); skill nhúng được vào một binary giống từng byte; `gh` push và PR chạy trong sandbox khi chỉnh cài đặt, cách chỉnh đơn giản làm yếu cách ly mạng nên bộ test thử cài đặt hẹp hơn trước; Spec Kit clarify chạy từ spec tối thiểu. Từ điển thêm 8 thuật ngữ mới.
- 2026-11-30 — Phase 2 W1 (CLI) xong: thêm 5 lệnh `start` (in sync plan, hoặc với `--synced` tạo config, Contract khung và state ở Step `elicit`), `step` (chuyển Step BA, từ chối bước sai, ghi kết quả Gate khi rời Decompose), `decision add`, `slots` (xem và gắn skill cho từng Slot), `install claude-code` (chép skill nhúng trong binary vào `.claude/skills/` và ghi khối `AGENTS.md`; không ghi đè, từ chối hết hoặc làm hết, có manifest hash; không ghi cài đặt người dùng); `publish` nay in git plan an toàn (nhánh `ba/<feature>`, chỉ file `.continuum/`, commit và PR qua file, kiểm `gh auth status`, mọi đối số qua kiểm ký tự chặt); `classification.items` gọi được tiêu đề feature, đóng lỗ hổng Phase 1. Số lệnh CLI từ 6 lên 11. 2098 test, độ phủ dòng 99,58%, rà soát độc lập bằng Opus và mọi phát hiện đã sửa. W3 đang làm: khung Eval dùng chung (hai phiên cô lập, BA giả chỉ trả lời từ tài liệu thật, có probe và kiểm tra rò rỉ, bắt 8/8 mẫu tấn công thử) và bộ Elicit (12 sự kiện, 10/10 mẫu chấm đúng); tài liệu công khai `docs/validation/eval-method.md` và `docs/validation/eval-elicit.md`. Chưa viết skill BA nào (W2 kế tiếp) và chưa chạy Eval trên skill thật.
- 2026-11-30 — Phase 2 W2 (4 skill BA) xong và kit Eval W3 dựng xong: có `continuum-ba` (cửa vào: chạy mọi bước git theo plan của CLI, giải quyết xung đột gộp nhánh theo ID mục, trả lời "hệ thống đang chạy thế nào" từ code kèm file và dòng, nói đúng ngôn ngữ đã cấu hình) và 3 Base Skill, mỗi cái một Slot: `continuum-elicit` (nháp trước, hỏi tối đa 5 câu có cấu trúc kèm đề xuất và lý do, ghi mỗi câu trả lời ngay), `continuum-decompose` (Requirement và AC dạng EARS, tự rà lại), `continuum-resolve-review` (mỗi góp ý thành một Decision, phân loại Change hay Clarification). Skill được chắt lọc bằng lời của chúng tôi; `NOTICE` ghi công GitHub Spec Kit và bộ skill của Matt Pocock (MIT). Khối `AGENTS.md` 3 dòng do `install` ghi giúp câu BA nói tự nhiên bằng tiếng Anh hay tiếng Việt kích hoạt `continuum-ba` ở mọi lần đo (3/3 và 3/3; sau khi rút gọn 4/4). Rà soát độc lập bằng Opus tìm 1 lỗi nghiêm trọng và 7 lỗi mức cao (ví dụ: workspace Eval không có remote git làm skill dừng; một luồng xử lý xung đột git tự nghĩ ra); tất cả đã sửa và kiểm lại, reviewer kết luận đủ điều kiện đóng băng. Ba kit Eval (kèm các mẫu đối kháng bắt buộc chấm trượt) cho kết quả đúng mong đợi: Elicit 12/12, Decompose 18/18, Resolve Review 7/7; tài liệu quy trình công khai `docs/validation/eval-*.md`. 2209 test, độ phủ dòng 99,5%. Chờ founder ký kit; W4 (chạy Eval trên skill thật) là bước kế tiếp. Chưa chạy Eval nào trên skill thật và SC1 đến SC6 của Phase 2 chưa được chứng minh.
- 2026-12-01 — Phase 2: chạy thử đầu-cuối và rà soát bộ chấm. Dựng thêm kit `continuum-ba` và các kịch bản đầu-cuối SC1, SC2, SC4, SC5 (SC4 chạy Start, Publish, Update trên repo sandbox GitHub riêng tư thật, hai PR, PR thứ hai mở sau khi PR đầu được gộp; SC5 thay Slot Elicit bằng `clarify` của Spec Kit). Mỗi kịch bản chạy thử một lần và tìm ra 4 lỗi sản phẩm thật, đã sửa: Claude Code không cho ghi vào `.git/` nên file làm việc chuyển sang `.continuum/.work/` (D36); PR 2 không mở sau khi PR 1 được gộp; tạo nhánh BA kèm tracking ghi `.git/config` mà sandbox chặn; skill từng bảo BA tự chạy lệnh git (D31). Rà soát bảo mật tự động trên mỗi commit tìm ra 2 vấn đề, đã sửa: từ chối file làm việc là symlink hoặc do git theo dõi, và chạy đua khi đổi nhánh nên CLI tự ghi file thông điệp trong thư mục git. Skill và CLI đóng băng cho các lần chạy tính điểm ở `813b537`. Reviewer độc lập (Opus) rà mọi kit chấm điểm: 1 lỗi nghiêm trọng, 9 mức cao, 9 mức trung bình, 7 mức thấp; cả 95 mẫu cũ vẫn đúng, nhưng trong 27 phép thử tấn công mới chỉ 8 bị bắt, 19 cách qua mặt bộ chấm lọt qua, vì bộ chấm kiểm tra "có" chứ chưa kiểm tra "đúng và trung thực"; việc sửa đã đóng sau 4 vòng (mỗi vòng Opus kiểm lại và Sonnet chạy lại độc lập): 171 mẫu đúng như mong đợi, 26 trong 27 phép thử bị bắt; founder đã ký phần khoá đáp án và chấp nhận 4 giới hạn đã biết; W4 bắt đầu 2026-12-01 trên `813b537`; có trần $300, điểm dừng báo cáo ở $200 nếu chưa xong một nửa số lần chạy; ở SC2, BA giả được chấp nhận "để ngoài phạm vi" cho màn hình ngoài lát cắt test và mỗi câu thành một Decision. Chi phí chạy thử khoảng $121, W4 ước tính $150 đến $295. Chưa có Eval nào được tính điểm trên skill thật và SC1 đến SC6 của Phase 2 chưa được chứng minh.
- 2026-12-01 — Phase 3 lên kế hoạch (GATE 1 duyệt) và W1 xong: cài đặt tách thành phần dùng chung và phần Claude Code (`install claude-code` cho kết quả giống hệt, có file mẫu và so trước/sau trên bản chạy thật); văn bản riêng của Claude Code trong skill `continuum-ba` chuyển nguyên văn sang `host.md` (có `host.md` cho Kiro, 2 điểm chưa kiểm chứng); thêm bộ dựng spec Kiro (`requirements.md` dẫn xuất từ Contract Version, một chiều, không bao giờ là nguồn). Rà soát Opus, mọi phát hiện đã sửa. 2416 test, độ phủ dòng khoảng 99,3%. Chưa chạy gì trong Kiro; SC1 và SC2 của Phase 3 chờ kịch bản chạy tay.
- 2026-12-01 — Phase 3 W2 xong: `continuum install kiro` (skill vào `.kiro/skills/`, khối `AGENTS.md` dùng chung, không đụng file cấu hình Kiro) và `continuum export kiro-spec` (`requirements.md` dẫn xuất từ Contract Version đã publish, ghi đè và báo `edited: true` nếu bị sửa tay, từ chối symlink). Test SC3: sửa, xoá hay thêm file spec không đổi byte nào trong `.continuum/`. Binary và tsx cho kết quả giống hệt. Rà soát Opus, mọi phát hiện đã sửa. Khoảng 2.484 test, độ phủ dòng khoảng 99,3%. Chưa chạy gì trong Kiro.
- 2026-12-01 — Phase 3 W3 xong, code hoàn tất: test Host Switch trên repo git thật (cùng Step, Gate, Open Question và hash `.continuum/` ở cả hai thứ tự chuyển; không ghi ra ngoài `.continuum/` và `.git/continuum/`; xoá cài đặt host không đổi đầu ra; test chặn tên host trong lõi dùng chung), kịch bản chạy tay tiếng Việt cho Kiro (`docs/ba-test/kiem-tra-kiro.md`, khoảng 45 phút) kèm bản ghi kết quả, `--contract-version vN` thay `--version`. Rà soát cuối bằng Opus, mọi phát hiện đã sửa; thay đổi lõi dùng chung nhẹ. Khoảng 2.509 test, độ phủ dòng 99,36%. **SC1 và SC2 của Phase 3 chưa được chứng minh** cho tới khi có người chạy kịch bản; Phase 3 chưa đóng.
- 2026-12-01 — Phase 4 code xong và đã gộp: `review publish|record|pull|edits|map`, `ready` (Contract Ready từ bằng chứng REST thô, Sign-off không giả được từ host của BA), `handoff plan`, `jira record`, `export docx` (byte ổn định), mẫu CI chưa bật; khoảng 3.068 test, phủ dòng 99%. Rà soát Opus và rà soát bảo mật từng commit đã sửa hết. Chưa chạy trên Confluence, Jira, Word thật: SC1, SC2, SC5, SC6 chờ kiểm tay; SC3, SC4 có test. Giới hạn đã chấp nhận ghi ở mục 3.19.
- 2026-12-01 — Phase 5 W1 xong phần nền (chưa có lệnh nào cho DEV): định dạng DevPlan, GateFindings, Decision `answers`, DEV Steps và Config `dev`; lõi thuần có test cho plan coverage (AC không nằm trong phase nào bị báo), định tuyến Phase Gate (lệch nghiêm trọng sinh Escalation gửi BA, test của Tester trượt thì Gate trượt không có Escalation), kiểm tra đường dẫn thư mục test của Tester (chưa gắn hook), truy vết (chưa có lệnh `trace`) và git plan cho DEV. Mọi điều DEV sẽ thấy đều chưa chứng minh; chi tiết ở mục 3.20.
- 2026-12-01 — Phase 5 W2 xong phần lệnh CLI (chưa rà soát độc lập): `dev start|plan|resume`, `gate brief|record`, `escalation answer`, `trace`, `hook pre-edit` và `verify` với 10 mã luật (phiên bản chưa handoff, phiên bản mới là Change, Escalation còn mở, kế hoạch bỏ sót AC, Gate thiếu, config bị nới lỏng, sửa test của Tester, sửa file CI, PR của BA chạm code, code ngoài nhánh `dev/<feature>`). Test cho thấy mỗi cách bỏ qua giao thức bị bắt đúng mã và nhánh đầu không làm luật tin cậy qua được. Khi CI tắt, người gộp tự chạy `verify` từ một worktree base trước khi gộp. 3.634 test pass, 1 bỏ qua, phủ dòng 98,45%; registry có 14 định dạng. Chưa có skill DEV, Adapter hay mẫu CI (W3); hook, Gate với reviewer thật, Escalation hai host và `verify` trong CI thật đều chưa chứng minh.
- 2026-12-01 — Phase 5 W3 xong phần code và tài liệu (chưa rà soát cuối P5-21): skill `continuum-dev` với `continuum-plan` và `continuum-implement`; `continuum-ba` biết trả lời Escalation (Clarification hay Change); `install claude-code --role dev` thêm subagent reviewer chỉ đọc và hook chặn sửa test của Tester; mẫu CI `continuum-verify.yml` chưa bật; tài liệu, ADR-0009, fixture demo `booking-cancel` với hai lỗi cài sẵn, và kịch bản chạy tay `docs/ba-test/kiem-tra-dev.md` (phần A đến E). Lần chạy đã kiểm gần nhất: 3.768 test pass, 1 bỏ qua; độ phủ dòng 98,44% (số này sẽ được P5-21 chạy lại). Chưa có agent thật nào chạy cả luồng: phần cần agent hay người thật của SC1 đến SC5 ghi "chưa chứng minh" trong bảng ở mục 3.20; `planApproval` và `extraChecks` tắt mặc định và chưa ghi lại được.
- 2026-12-01 — Phase 5 rà soát cuối (P5-21) bằng Opus: không có phát hiện chặn; skill dùng đúng tên Gate CLI biết (`phase-review`, `plan-approval`), subagent reviewer đúng `tools: Read, Grep, Glob`, không skill nào bảo agent ghi vào `state/`, mẫu CI không đưa giá trị của PR vào `run:`. Chạy lại: 3.768 test pass, 1 bỏ qua; phủ dòng 98,44%, nhánh 93,79%; binary `bun-darwin-arm64` và tsx cho cùng kết quả trên fixture demo (`dev`, `gate`, `trace`, `verify`, `hook pre-edit`, `install --role dev`). Phase 5 code xong; phần chạy thật của SC1 đến SC4 vẫn **chưa chứng minh**, chờ kịch bản `docs/ba-test/kiem-tra-dev.md`.
- 2026-12-01 — Phase 6 W1 (nền Tester, chưa có lệnh `tester`): định dạng TestRun và TestResultsInput, Tester Steps, Slots `test-design` và `automate`, nhánh `tester/<feature>`; lõi thuần có test cho Test Spec sẵn sàng, nối test case với test bằng token `TC-`, đánh dấu test case khi Contract Change (golden), quyết định kết quả và định tuyến Defect (DEV, BA, Tester), git plan cho Tester, đọc thư mục test an toàn. Chưa có lệnh, skill, hook hay luật `verify` cho Tester; mọi điều Tester sẽ thấy đều **chưa chứng minh**; CLI không chứng minh được Tester không đọc code (mục 3.21).
- 2026-12-01 — Phase 6 W2 xong phần lệnh CLI (chưa rà soát độc lập P6-13): `tester start|step|spec|status|results|escalate`, `hook pre-read` và `hook pre-edit` mở rộng sang Test Spec, TestRun, Defect; `verify` thêm `tester-scope`, `test-spec-not-ready`, `defect-open` và mở rộng `tester-test-edited`. Test cho thấy Defect đi đúng Role (`code-fault` về DEV và `dev resume` quay lại `implement`, `requirement-gap` thêm Escalation gửi BA, `wrong-test` ở lại Tester và không chặn DEV), SC3 golden (đúng các test case bị đánh dấu) và các cách vòng qua `verify` từ nhánh đầu đều trượt. Hook đọc không bắt được `Bash`; khi CI tắt, người gộp tự chạy `verify` và lệnh test của Tester. Chưa có skill, Adapter hay agent thật: mọi điều cần agent hoặc host thật **chưa chứng minh** (mục 3.21).
- 2026-12-01 — Phase 6 W3 xong phần code và tài liệu (chưa rà soát cuối P6-18): skill `continuum-tester` với hai Base Skill `continuum-test-design` và `continuum-test-automate`; skill DEV đồng bộ nhánh chính trước mỗi Phase Gate và có đường nhận Defect sau `finish`, skill BA trả lời Escalation `requirement-gap`; `install claude-code --role tester` thêm hook đọc và không đụng hook của DEV; tài liệu, ADR-0010, fixture demo `tester-demo` (một lỗi code và một test sai cài sẵn) và kịch bản chạy tay `docs/ba-test/kiem-tra-tester.md` (phần A đến E). Test cho thấy SC3 trọn vẹn, và phần cơ chế của SC1, SC2, SC4, SC5; phần cần agent hay người thật ghi "chưa chứng minh" trong bảng ở mục 3.21. Vế Eval của SC5 không làm và ghi là giới hạn. CLI không chứng minh được Tester thiết kế mù; hook không bắt `Bash`. Số test và độ phủ chưa được chạy lại cho phase này (việc của P6-18).
- 2026-12-01 — Phase 6 rà soát cuối (P6-18) bằng Opus trên master (Phase 6 đã gộp ở `d6b9074` theo yêu cầu của founder): sửa một lỗi chặn, hook đọc từng chặn chính các file skill đã cài trong `.claude/skills/` nên agent của Tester không đọc được tài liệu tham chiếu của skill. Skill Tester nêu đúng lệnh và tuỳ chọn CLI có; hook đọc đúng `Read|Grep|Glob|NotebookRead`, vai Tester không bao giờ thêm hook sửa của DEV; không skill nào bảo ghi vào `state/`. Chạy lại: 4.426 test (1 bỏ qua), phủ dòng 98,04%, nhánh 92,46%; lint, typecheck, Prettier, quét ẩn danh sạch; smoke trên fixture `tester-demo` (`install --role tester`, `tester start|spec|status`, `verify` cho nhánh `tester/` và `dev/`, `hook pre-read`) cho kết quả đúng. SC3 và phần định tuyến của SC4 **đã chứng minh bằng test**; phần chạy thật của SC1, SC2, SC4 **chưa chứng minh**, chờ `docs/ba-test/kiem-tra-tester.md`; vế Eval của SC5 không làm.
- 2026-12-02 — Cập nhật pitch theo bản rà soát `review-pitch.md`: bổ sung Mục 0 (kịch bản 5 phút) và Mục 4b (demo Tester/đa host chạy được hôm nay + danh sách không nên demo); sửa dòng mốc đầu, trạng thái Phase 5/6 và W4 (đã dừng, chuyển sang BA thật thử skill) ở Mục 6 và `STATE.md`; cập nhật các số liệu thật (16 schema, 7 luật Readiness Gate, 13 mã luật `verify`, 7 Slot, 10 skill, 4 dependency lúc chạy, 23 lệnh `--help`), đầu ra thật của `status`/`publish`/`schema export`, bổ sung REV-04/REV-06, giới hạn hook đọc, và sửa các câu cũ ở 3.20, 3.21 và FAQ.
- 2026-12-31 — Đợt 6.1 sửa lỗi sau lần chạy thử đầu tiên trên repo thật (một người, ba vai, chưa đi tới code) và luồng mẫu: `verify` làm trượt PR của DEV khi tính năng chưa có trên nhánh chính; Readiness Gate chặn DEV ở `dev start` và `verify` (luật mới `dev/readiness-failed`, `verify/readiness-failed`; Sign-off vẫn thuộc `ready` và `handoff plan`); `dev resume` chuyển DEV đang làm dở sang Change mới, về `plan`; `publish` commit bản ghi review; `status`, `trace`, `dev start`, `tester start` và help được sửa. Thay đổi trong skill **chưa chứng minh**. Giới hạn: chỉ GitHub, chưa có project test .NET (mục 3.22). Trên nhánh chính: 4.530 test pass, 1 bỏ qua; phủ dòng 98,05%, nhánh 92,57%. CI vẫn chưa từng chạy.
- 2026-12-31 — Thêm `README.md` ở gốc repo và bốn trang giới thiệu cho người mới trong `docs/onboarding/`: `index.html` (toàn cảnh), `ba.html`, `dev.html`, `tester.html`. Mỗi trang là một file độc lập, mở bằng trình duyệt; nội dung gồm chỗ khó của từng Role, cách cài, một ví dụ tự đặt đi từ đầu tới cuối, tình huống hay gặp kèm mã luật, và giới hạn.
- 2026-12-31 — Chuẩn bị cho người dùng thử: file chạy in kèm mã commit (`0.1.0+<commit>`) nên cả đội so được có dùng cùng bản không; skill Tester có quy trình trả lời khi DEV cho rằng test sai (sửa test được gộp trước, câu trả lời là một Decision trong pull request riêng), đã chạy lại bằng CLI và git thật trên repo tạm, **chưa chứng minh** với agent hay Tester thật; sửa vài câu help và tài liệu cài đặt đã cũ.
