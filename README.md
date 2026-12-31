# Continuum

Continuum là bộ quy trình chung cho BA, DEV và Tester, chạy ngay trong AI agent mà mỗi người đang dùng. Yêu cầu của BA thành một **Contract** nằm trong repo code. DEV viết code và Tester viết test theo đúng Contract đó. Một công cụ dòng lệnh tên `continuum`, không gọi AI, kiểm từng bước bàn giao.

Không có app riêng, không có server, không có database. Mọi thứ là file trong repo.

**Trạng thái (31/12/2026):** code cho cả ba Role đã có và có test tự động. Chưa có ba người thật (một BA, một DEV, một Tester) nào chạy trọn luồng. Hôm nay chỉ dùng với Claude Code và GitHub. Xem [Đã chạy được tới đâu](#đã-chạy-được-tới-đâu).

## Đọc theo Role

| Bạn là | Mở trang này |
|---|---|
| Người mới, muốn xem toàn cảnh | [docs/onboarding/index.html](docs/onboarding/index.html) |
| BA | [docs/onboarding/ba.html](docs/onboarding/ba.html) |
| DEV, hoặc người gộp pull request | [docs/onboarding/dev.html](docs/onboarding/dev.html) |
| Tester | [docs/onboarding/tester.html](docs/onboarding/tester.html) |

GitHub hiện file `.html` dưới dạng mã nguồn. Hãy clone repo hoặc tải file về, rồi mở bằng trình duyệt. Mỗi trang là một file độc lập, gửi riêng cho đồng nghiệp được.

## Vấn đề

BA, DEV và Tester đều đã dùng AI, nhưng AI của mỗi người chỉ biết phần việc của người đó.

- **Bàn giao qua Word, chat và họp.** Người nhận phải giải thích lại từ đầu cho AI của mình.
- **Yêu cầu đổi mà không ai biết chắc đổi ở đâu.** Chỗ bôi vàng có đủ không, không ai trả lời được.
- **AI tự đoán chỗ chưa rõ.** Đoán sai thì tới vòng test tích hợp mới lộ.
- **AI của DEV tự viết code rồi tự viết test cho code đó.** Hiểu sai yêu cầu thì code sai, test cũng sai theo, và vẫn xanh.

## Cách hoạt động

1. **BA** nói yêu cầu bằng lời thường. Agent viết Contract, hỏi lại chỗ thiếu. Mỗi tiêu chí chấp nhận (AC) có mã riêng, ví dụ `REQ-001.AC-02`.
2. **Readiness Gate** kiểm hình thức của Contract: còn câu hỏi mở không, AC đủ phần chưa, mục nào do AI suy ra mà BA chưa xác nhận.
3. **Publish** tạo một Contract Version không đổi được nữa (`v1`, `v2`…). Người review góp ý và Sign-off trên đúng bản đó.
4. Khi pull request của BA được gộp vào nhánh chính, **DEV** và **Tester** bắt đầu song song. DEV code theo từng phase; Tester viết test từ Contract, không đọc code.
5. Cuối mỗi phase, **Phase Gate** chạy test của Tester và cho một reviewer ngữ cảnh mới đối chiếu code với AC. Lệch nghiêm trọng thì dừng, thành **Escalation** gửi về đúng Role.
6. Test trượt thành **Defect**: lỗi code về DEV, yêu cầu hở về BA, test sai ở lại Tester.
7. Trước khi gộp, **`continuum verify`** kiểm pull request dựa trên nhánh chính. Trượt thì không gộp.

Bốn thứ giữ luật, và không chắc như nhau: lệnh `continuum` từ chối thật; người gộp pull request là chốt cuối khi CI tắt; hook trong Claude Code chặn sớm nhưng vòng qua được; skill chỉ là lời dặn, agent có thể bỏ qua.

## Bắt đầu nhanh

Phần này dành cho DEV hoặc người cài cho cả đội.

### 1. Lấy file chạy `continuum`

Chưa có bản phát hành để tải. File chạy phải build từ repo, và `dist/` không nằm trong git. Một người build rồi chép cho người khác cũng được: máy dùng file chạy không cần Node, pnpm hay Bun.

Máy build cần: quyền đọc repo, git, Node từ 22.12, pnpm 11 và Bun (cấu hình CI ghim 1.3.11).

```sh
git clone https://github.com/CheesesNguyen/continuum.git
cd continuum
pnpm install --frozen-lockfile
pnpm build:binary bun-darwin-arm64
mkdir -p ~/.local/bin
cp dist/continuum-darwin-arm64 ~/.local/bin/continuum
continuum --version
```

Lệnh cuối in số phiên bản kèm mã commit đã build, ví dụ `0.1.0+dbc8296`, là được. Nếu máy báo không tìm thấy lệnh, thêm `~/.local/bin` vào `PATH`.

Máy khác thì thay `bun-darwin-arm64` (Mac chip Apple) bằng `bun-darwin-x64`, `bun-linux-x64`, `bun-linux-arm64`, `bun-windows-x64` hoặc `bun-windows-arm64`. Đến nay file chạy mới được thử trên Mac chip Apple. Cả đội phải thấy cùng một chuỗi phiên bản. Đuôi `.dirty` nghĩa là bản đó build từ mã còn thay đổi chưa commit, `+unknown` là lúc build không đọc được commit: đừng phát hai loại này cho cả đội.

### 2. Cài vào repo của dự án

Làm một lần cho mỗi repo, ở thư mục gốc của repo dự án (không phải repo Continuum):

```sh
continuum init --language vi
continuum install claude-code --role dev
continuum check
```

- `init` phải chạy trước. Chưa có `.continuum/` thì `install` từ chối.
- `install` chép 10 skill vào `.claude/skills/`, thêm một khối vào `AGENTS.md`, thêm reviewer và hook cho DEV.
- `check` in `0 features checked: no problems`.

Khai báo Tester trong `.continuum/config.yaml` bằng tên đăng nhập GitHub của họ:

```yaml
schemaVersion: 1
language: vi
dev:
  testerTests:
    dir: tests/continuum/
    testers: [ten-github-cua-tester]
```

Đưa `.continuum/`, `.claude/skills/`, `.claude/agents/`, `AGENTS.md` (và `CLAUDE.md` nếu có đổi) vào nhánh chính bằng một pull request riêng. Đừng commit `.claude/settings.local.json`: đó là file cá nhân.

### 3. Mỗi người trên máy của mình

Ai cũng cần Claude Code, file chạy `continuum`, GitHub CLI đã `gh auth login`, và một bản clone của repo dự án.

| Role | Chạy trong bản clone của mình | Rồi mở Claude Code và nói |
|---|---|---|
| BA | không cần thêm gì | "Tôi muốn bắt đầu một yêu cầu mới: …" |
| DEV | `continuum install claude-code --role dev` | "Làm tính năng huy-dat-phong" |
| Tester | `continuum install claude-code --role tester` | "Thiết kế test cho huy-dat-phong" |

Tester phải dùng bản clone riêng, không chung thư mục với DEV: hook của Tester chặn đọc code nguồn. Confluence và Jira là phần thêm, xem [docs/setup/atlassian.md](docs/setup/atlassian.md).

### Xem thử, không cần agent

Chạy ở thư mục gốc của repo Continuum. Dữ liệu mẫu là tính năng huỷ đặt chỗ, do nhóm tự tạo:

```sh
rm -rf /tmp/continuum-demo && mkdir /tmp/continuum-demo
cp -R test/fixtures/features/tester-demo/repo/. /tmp/continuum-demo/
cd /tmp/continuum-demo && git init -q .
continuum diff booking-cancel v1 v2
continuum tester status booking-cancel
```

`diff` chỉ ra AC nào đổi giữa hai bản. `tester status` chỉ ra đúng test case nào phải xem lại vì AC đó đổi.

## Lệnh hay dùng

Trong Claude Code, agent tự chạy các lệnh này. Bạn gõ tay khi muốn xem hoặc kiểm.

| Lệnh | Để làm gì |
|---|---|
| `continuum status [feature]` | Bản mới nhất, Readiness Gate, mục còn mở, mỗi Role đang ở Step nào |
| `continuum check [feature]` | Kiểm mọi file, rồi chạy Readiness Gate |
| `continuum diff <feature> v1 v2` | Đổi gì giữa hai bản, là Change hay Clarification |
| `continuum trace <feature>` | Mỗi AC có test case nào, làm ở phase nào, nằm ở file nào |
| `continuum tester status <feature>` | Test case phải xem lại, AC chưa có test, Defect đang mở |
| `continuum verify …` | Kiểm một pull request trước khi gộp, xem [docs/setup/dev.md](docs/setup/dev.md) |

Mọi lệnh đều có `--help`. Mã thoát: 0 là ổn, 1 là Gate hoặc luật trượt, 2 là file hỏng hoặc bị sửa sau khi publish, 3 là dùng sai hoặc bị từ chối, 4 là lỗi của chính `continuum`. Riêng hook trả 2 khi chặn.

## Đã chạy được tới đâu

**Đã có test tự động:** các Gate, Contract Version không sửa lén được, Sign-off giả bị từ chối, Escalation và Defect về đúng Role, các luật `verify`. Bộ test hiện có 4.556 test đạt, 1 bỏ qua.

**Đã chạy với agent thật:** ba phiên Claude Code mới, mỗi phiên nhận một Contract và một module có 8 chỗ lệch cài sẵn. Cả ba lần đều tìm đủ 8 chỗ và nêu đúng mã. Đây là một module, một Contract và một model, chưa phải kết luận chung. Chi tiết: [criterion-1.md](docs/validation/criterion-1.md).

**Chưa chứng minh:**

- Chưa có BA, DEV và Tester thật nào chạy trọn luồng. Mới có một lần chạy thử, một người đóng cả ba vai, dừng trước khi viết code.
- CI chưa từng chạy. Có mẫu trong `templates/ci/github/`, chưa bật. Người gộp pull request phải tự chạy `verify`; bỏ bước đó thì không gì chặn.
- Các bước Confluence, Jira và Word chưa chạy trên hệ thống thật. Code chỉ hỗ trợ bản Data Center.
- Kiro đã có skill nhưng chưa ai chạy thử trong Kiro. Codex và Antigravity chưa làm.

**Giới hạn hiện tại:**

- Chỉ GitHub. GitLab hay remote khác thì phải tự mở và gộp request.
- Chưa có project test cho .NET.
- Readiness Gate kiểm hình thức, không kiểm nghĩa. Chỗ mơ hồ vẫn cần người đọc.
- Contract trượt Readiness Gate vẫn publish được để review. Nó bị chặn ở Contract Ready, `handoff plan`, `dev start` và `verify`.
- `dev start` và `verify` không kiểm Sign-off. Việc đó thuộc `ready` và `handoff plan`, do người gộp pull request của BA chạy.
- CLI không chứng minh được Tester không đọc code, cũng không biết reviewer ở Phase Gate đọc có kỹ không.

Danh sách đầy đủ nằm trong [docs/formats.md](docs/formats.md), các mục "Known limits".

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [GLOSSARY.md](GLOSSARY.md) | Từ vựng chuẩn. Dùng đúng các từ này |
| [docs/setup/dev.md](docs/setup/dev.md) | Cài cho DEV, lệnh của người gộp, mẫu CI |
| [docs/setup/tester.md](docs/setup/tester.md) | Cài cho Tester |
| [docs/setup/atlassian.md](docs/setup/atlassian.md) | Confluence, Jira và kiểm Sign-off |
| [docs/formats.md](docs/formats.md) | Mọi định dạng file, mã luật, giới hạn |
| [docs/adr/](docs/adr/) | Các quyết định kiến trúc và lý do |
| [docs/ba-test/](docs/ba-test/) | Kịch bản để người thật chạy thử |
| [docs/pitch/tinh-nang.md](docs/pitch/tinh-nang.md) | Chi tiết từng tính năng và bằng chứng |

## Cấu trúc repo

| Thư mục | Nội dung |
|---|---|
| `src/` | CLI `continuum` (TypeScript, Zod) |
| `skills/` | 10 skill dùng chung: 4 cho BA, 3 cho DEV, 3 cho Tester |
| `hosts/` | Phần riêng của từng agent: Claude Code, Kiro |
| `templates/ci/github/` | Mẫu CI, chưa bật |
| `test/` | Test và dữ liệu mẫu |
| `scripts/` | Build file chạy, nhúng skill, quét ẩn danh |
| `docs/` | Tài liệu |
| `.planning/` | Kế hoạch, yêu cầu, trạng thái từng Phase |

## Phát triển Continuum

```sh
pnpm install
pnpm -s dev --help     # chạy CLI từ mã nguồn
pnpm test
pnpm lint
pnpm typecheck
pnpm format:check
```

- CLI không gọi mạng, không gọi AI và không chạy git. Nó in kế hoạch git để agent làm theo ([ADR-0007](docs/adr/0007-cli-never-runs-git-it-emits-a-publish-plan.md)).
- Sửa `skills/` hoặc `hosts/` xong thì chạy `pnpm embed-skills` để cập nhật bản nhúng trong CLI.
- Thêm mã luật mới thì ghi vào `docs/formats.md`; có test kiểm việc này.

Các skill được viết lại từ ý tưởng của GitHub Spec Kit và bộ skill của Matt Pocock, ghi công trong [NOTICE](NOTICE).
