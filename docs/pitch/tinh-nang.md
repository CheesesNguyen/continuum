# Continuum: những gì đã làm được

> Tài liệu sống để thuyết trình và pitch. Cập nhật sau mỗi đợt làm việc (xem mục 8).
> Mốc hiện tại: 2026-11-29, commit `08f5b8b` cộng các thay đổi Wave 4 (Readiness Gate, `publish`) chưa commit. Chỉ ghi những gì **đã có trong code**; phần chưa làm nằm riêng ở mục 6.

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

Tổng cộng 9 định dạng file, đều có schema. Contract Version được tạo bằng lệnh `publish` (xem 3.6).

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

- **Là gì:** 6 luật máy kiểm tra **hình thức** của Contract (không kiểm tra ý nghĩa; chỗ mơ hồ vẫn do Required Reviewer bắt). Mỗi lỗi nêu ID của mục và lý do. Supporting material không bao giờ bị kiểm.
- **Vì sao quan trọng:** BA biết chính xác còn thiếu gì trước khi gửi review; DEV lead và CI có kết quả pass/fail máy đọc. Contract rỗng không còn "qua", và một Decision do AI suy ra không đóng được Open Question.

| Luật | Kiểm tra |
|---|---|
| `gate/ears-parts` | Mỗi AC có đủ các phần theo pattern, không thừa phần |
| `gate/requirement-coverage` | Có ít nhất một Requirement; mỗi Requirement có AC và user story đủ ý |
| `gate/field-complete` | Mỗi Field mô tả đủ 5 thuộc tính (được ghi `none`); `limits: {}` không tính |
| `gate/message-refs` | Message được AC tham chiếu thì tồn tại; mỗi Message có AC dùng |
| `gate/open-questions` | Không còn Open Question mở; đóng được khi có Decision hợp lệ, đã được BA xác nhận |
| `gate/provenance` | Mọi mục `ai-inferred` đã được BA xác nhận |

- **Bằng chứng (SC2):** trên tài liệu directory-search đã ẩn danh, bản as-found, Gate báo đúng 53 chỗ hở: field-complete 20, open-questions 18, provenance 10, requirement-coverage 4, message-refs 1. Trong đó có một Message không AC nào dùng và một Requirement tích hợp thư mục không có AC. Bản resolved (kèm Decision) báo 0. Test so khớp từng cặp {luật, ID} với bảng kỳ vọng.

### 3.6 `continuum publish <feature>`: Contract Version bất biến

- **Là gì:** tạo `versions/vN.yaml`, bản chụp Contract cùng các Decision của nó, với content hash tính trên cả hai.
- **Vì sao quan trọng:** review, Sign-off và Handoff luôn gắn với một version cố định; BA và reviewer thấy mọi sửa đổi sau khi publish.
- **Quy tắc:** từ chối khi nội dung không đổi (mã 3); ghi lại kết quả Gate nhưng không đòi pass; từ chối khi có file không hợp lệ (mã 2). Hai lệnh publish đồng thời không ghi đè nhau: file được tạo độc quyền, bên thua báo `publish/conflict`.
- **`check` bắt mọi sửa về sau:** `version/hash-mismatch` (version bị sửa), `version/decision-changed` và `version/decision-missing` (Decision mà version liệt kê bị sửa hoặc mất), `version/chain`, `version/gap`, `version/file-name`. Đây là bằng chứng SC3.
- **Giới hạn:** chuỗi hash cho thấy việc sửa, không ngăn được; phần chặn là việc của git và CI `verify` (Phase 5).
- **Ví dụ:** xem mục 4.

### 3.7 Hiển thị AC bằng tiếng Việt và tiếng Anh

- **Là gì:** từ các phần EARS đã lưu, dựng lại một câu hoàn chỉnh theo ngôn ngữ của Contract, kèm nội dung Message được tham chiếu.
- **Vì sao quan trọng:** BA và reviewer đọc tiếng Việt tự nhiên; máy vẫn giữ nguyên dạng có cấu trúc.
- **Dấu hiệu nhìn thấy được:** phần còn thiếu hiện thành `‹thiếu: trigger›`; phần có nhưng pattern không dùng hiện thành `‹không dùng state: "…"›`; Message không tồn tại hiện thành `‹không tồn tại: MSG-009›`. Không có gì bị lặng lẽ bỏ qua.
- **Ví dụ** (pattern `unwanted`, tiếng Việt): "Nếu email không khớp tài khoản nào thì hệ thống phải hiển thị MSG-001 và không gửi email." Từ khoá tiếng Việt cho pattern `optional` ("đối với trường hợp có") là bản tạm, chờ BA duyệt cách dùng từ.

### 3.8 Một file chạy được, không cần Node, không có LLM, không có server

- **Một file chạy:** có script build và cấu hình CI cho `bun build --compile` ra binary cho macOS (Intel, Apple Silicon), Windows và Linux. Người dùng cuối không cần cài Node. Ghi chú: phiên viết tài liệu này chưa chạy lại bước build binary; phần demo ở mục 4 dùng `tsx`.
- **Không có LLM trong CLI:** CLI không gọi mô hình nào. Phần dependency lúc chạy chỉ có 3 gói (`commander`, `yaml`, `zod`) và có test canh để không lọt SDK LLM vào.
- **Không có server:** mọi trạng thái là file trong repo. Dữ liệu của ngân hàng không rời repo vì Continuum; công việc AI chạy trong agent mà đội đã dùng.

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

```sh
continuum check          # thoát với mã 2
continuum check --json
```

```text
.continuum/features/dat-phong/contract.yaml:8:15 schema/invalid: requirements[0].priority: Invalid option: expected one of "P1"|"P2"|"P3"
1 feature checked: 1 problem
```

```json
{ "ok": false, "data": { "features": ["dat-phong"] },
  "errors": [ { "rule": "schema/invalid", "kind": "invalid",
    "file": ".continuum/features/dat-phong/contract.yaml", "line": 8, "column": 15,
    "message": "requirements[0].priority: Invalid option: expected one of \"P1\"|\"P2\"|\"P3\"" } ] }
```
(JSON thật được thụt lề nhiều dòng; ở đây gộp lại cho gọn.)

Điểm để nói khi demo: lỗi chỉ đúng dòng 8, cột 15; cùng một kết quả cho người đọc (text) và cho agent hoặc CI (`--json`). File hỏng (mã 2) được báo trước; Readiness Gate (mã 1) chỉ chạy khi file hợp lệ.

### Readiness Gate trên tài liệu thật (đã ẩn danh)

Copy bản as-found của fixture directory-search vào repo demo (`init --feature directory-search`, rồi chép `test/fixtures/features/directory-search/as-found/contract.yaml` đè lên `contract.yaml`):

```sh
continuum check directory-search      # mã 1
```

```text
.../contract.yaml:15:5 gate/provenance: REQ-001: still ai-inferred, needs BA confirmation
.../contract.yaml:28:9 gate/field-complete: REQ-001.FLD-01: needs default
.../contract.yaml:340:5 gate/requirement-coverage: REQ-004: needs story.why
.../contract.yaml:730:5 gate/message-refs: MSG-011: no acceptance criterion refers to it
.../contract.yaml:769:5 gate/open-questions: OQ-001: unresolved question, needs resolvedBy
... (tổng 53 dòng)
1 feature checked: 53 problems
```

### Publish và bất biến

Trên `dat-phong` ở trạng thái khung ban đầu (file hợp lệ, còn 1 finding của Gate):

```sh
continuum publish dat-phong   # published v1 (sha256:02b58b0e…, readiness: 1 finding)   mã 0
continuum publish dat-phong   # continuum: nothing to publish: draft equals v1          mã 3
# sửa title trong contract.yaml
continuum publish dat-phong   # published v2 (sha256:37347949…, readiness: 1 finding)   mã 0
# sửa tay một dòng trong versions/v1.yaml
continuum check dat-phong     # mã 2
```

```text
.continuum/features/dat-phong/versions/v1.yaml:3:14 version/hash-mismatch: Contract Version v1 was modified after publishing
1 feature checked: 1 problem
```

Điểm để nói: publish không đòi Gate pass (kết quả được ghi lại trong version), nhưng không ai sửa lén được một version đã publish.

## 5. Con số

| Chỉ số | Giá trị | Nguồn |
|---|---|---|
| Số test | 1286 test, 51 file test, tất cả pass | `pnpm -s coverage` |
| Độ phủ | 99,83% câu lệnh, 97,29% nhánh, 100% hàm, 99,83% dòng | `pnpm -s coverage` |
| Định dạng file có schema | 9 | `src/schemas/registry.ts` |
| Luật Readiness Gate | 6 (đúng 53 chỗ hở trên bản as-found, 0 trên bản resolved) | `src/gate/rules/`, `test/gate/readiness.test.ts` |
| Tài liệu BA thật đã phân tích | 6 | Mục 2 |
| Fixture dựng từ tài liệu thật (đã ẩn danh) | 2 (một tính năng đầy đủ; một cặp hai phiên bản liên tiếp) | `test/fixtures/features/` |
| Dependency lúc chạy | 3 | `package.json` |
| Lệnh CLI | 3 (`init`, `check`, `publish`) | `src/cli/main.ts` |

## 6. Đang làm / sắp có

**Phase 1 (đang làm), các việc còn lại theo `PLAN.md`** (Readiness Gate và `publish` đã xong, xem 3.5 và 3.6):
- **`diff` và phân loại Change / Clarification:** so hai version và phân loại, kể cả Decision đổi phân loại.
- **`status`:** Contract đang ở đâu, vì sao chưa Ready.
- **Ghi Workflow state** vào repo sau mỗi lần publish.
- **Xuất JSON Schema** cho validator bên ngoài.
- **SC1:** một coding agent kiểm chứng code theo Contract dựng từ tài liệu thật (kiểm tay, chưa làm).

**Các phase sau (một dòng mỗi phase):**
- Phase 2: BA Workflow trên Claude Code, BA đi từ yêu cầu mơ hồ đến Contract qua Readiness Gate mà không gõ lệnh git.
- Phase 3: Adapter cho Kiro và Host Switch giữa hai agent.
- Phase 4: review và Sign-off trên Confluence, Contract Ready, Handoff, Jira mirror, xuất docx.
- Phase 5: DEV Workflow với Gate, Escalation và `continuum verify` trong CI.
- Phase 6: Tester thiết kế test độc lập từ Contract, Defect chuyển đúng Role.
- Phase 7: Codex, Antigravity và kịch bản end-to-end V1.

**Chưa có, nói thẳng khi pitch:**
- Chưa có BA Workflow trong AI agent nào; hôm nay BA chưa dùng được Continuum trong Claude Code hay Kiro.
- Chưa có DEV Workflow và Tester Workflow.
- Chưa có Adapter cho host nào.
- Chưa có Confluence, Jira; chưa có Sign-off thật.
- Chưa có `diff`, `status`; chưa có trạng thái Contract Ready (cần Sign-off thật ở Phase 4).
- Chưa kiểm chứng bằng ca thật theo tiêu chí SC1.

## 7. Câu hỏi hay gặp

**Dữ liệu có rời khỏi ngân hàng không?**
Continuum không thêm đích đến nào. CLI không gọi LLM và không có server của Continuum; trạng thái là file trong repo (ADR-0001, `PROJECT.md`). Phần AI chạy trong agent mà đội đã được phép dùng, trên token của chính họ. Hiện CLI cũng chưa gọi Confluence hay Jira.

**Dùng được với AI agent nào?**
V1 nhắm tới Claude Code, Kiro, Codex và Antigravity, theo thứ tự xây Claude Code, Kiro, Codex, Antigravity. Lõi dùng chung chỉ dựa vào `SKILL.md`, `AGENTS.md`, lệnh shell và file trong repo. Hôm nay chưa có Adapter nào hoàn chỉnh.

**BA không dùng git thì sao?**
Mục tiêu của Phase 2 là BA làm việc trong agent và không gõ lệnh git nào; agent lo phần đó. Việc này chưa làm, nên đây là cam kết của lộ trình, chưa phải tính năng.

**Sao không dùng luôn Jira/Confluence?**
Hai công cụ đó không kiểm tra được hình thức của yêu cầu hay đối chiếu code với từng AC. Continuum giữ nội dung Contract chỉ ở repo (ADR-0002); Confluence là nơi đọc, comment và Sign-off, còn Jira chỉ nhận thông báo một chiều. Không đồng bộ hai chiều.

**Sign-off được chứng minh thế nào?**
File Sign-off trong repo chỉ là bản sao và luôn ở trạng thái `unverified`, nên agent không thể tự ghi một Sign-off để Contract thành Ready (đã có trong schema và test); `check` còn bắt record trỏ vào version không tồn tại hoặc sai hash. Xác nhận thật diễn ra trên Review Surface (Confluence) ở Phase 4, chưa làm. Mọi Sign-off gắn với một Contract Version cụ thể và content hash của nó.

## 8. Nhật ký cập nhật

- 2026-11-29 — Wave 1–3: có định dạng Contract (Requirement, AC dạng phần EARS, Field, Message, Open Question, Supporting material, provenance), Decision, Escalation, Defect, Test Spec, Sign-off record, Workflow state, Contract Version và content hash; lệnh `init` và `check` (lỗi `file:dòng:cột`, kiểm tra toàn vẹn, `--json`); hiển thị AC tiếng Việt và tiếng Anh; 2 fixture ẩn danh dựng từ tài liệu thật. 1161 test pass, độ phủ 99,55% câu lệnh.
- 2026-11-29 — Wave 4: Readiness Gate với 6 luật trong `check` (SC2: đúng 53 chỗ hở trên tài liệu directory-search bản as-found, 0 trên bản resolved; Contract rỗng không còn qua; Decision do AI suy ra không đóng được Open Question); lệnh `publish` tạo Contract Version bất biến, từ chối khi không đổi, hai publish đồng thời không ghi đè nhau, `check` bắt mọi sửa sau publish và Sign-off record sai version hoặc sai hash (SC3); escape ký tự điều khiển ở đầu ra, `init` và `publish` không ghi qua symlink. 1286 test pass, độ phủ 99,83% câu lệnh.
