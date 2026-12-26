# crew: đội agent rẻ và nhanh cho Claude Code

[English](README.md) | **Tiếng Việt**

[![test](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml/badge.svg)](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml)

Plugin Claude Code giúp chạy nhiều agent nền **rẻ** mà không mất chất lượng hay tốc độ. Gồm 5 agent theo vai trò (đã chọn sẵn model và mức suy nghĩ), skill điều phối có bước kiểm tra trước khi báo xong, 2 script tiết kiệm token, hook nhắc luật sống sót qua compact, và trang theo dõi agent chạy trên máy (tiếng Anh và tiếng Việt).

![Chế độ đơn giản: mỗi việc một dòng, đang làm gì, chỗ nào cần xem (dữ liệu mẫu)](docs/dashboard-simple-vi.png)

<sub>Dữ liệu mẫu · Bấm **VI** trên đầu trang để chuyển sang tiếng Việt.</sub>

---

## Mới dùng? 4 bước
1. **Cài đặt**: gõ `/plugin marketplace add kingkongqn4444/agent-crew`, rồi `/plugin install crew@agent-crew`, sau đó mở lại Claude Code.
2. **Thiết lập project**: gõ `/crew:setup`. Nó xem qua project, cho bạn thấy sẽ thêm gì, và chỉ ghi khi bạn đồng ý.
3. **Giao việc**: gõ `/crew:go` rồi nói bạn muốn gì bằng lời thường, ví dụ `/crew:go thêm form liên hệ, có test`. Bạn thấy danh sách việc và ước tính token trước.
4. **Theo dõi**: gõ `/crew:watch`. "Đã kiểm chứng" nghĩa là script đã chạy các bước kiểm tra của việc đó và đều qua (việc cần gu như bài viết, ảnh thì do agent thứ hai chấm điểm), không phải chỉ là agent nói "xong".

---

## Mục lục
- [Vì sao tiết kiệm token](#vì-sao-tiết-kiệm-token)
- [Có gì bên trong](#có-gì-bên-trong)
- [Cài đặt](#cài-đặt)
- [Lớp bảo vệ](#lớp-bảo-vệ)
- [Cách dùng](#cách-dùng)
- [Trang theo dõi](#trang-theo-dõi)
- [Script tiết kiệm token](#script-tiết-kiệm-token)
- [Cấu hình](#cấu-hình)
- [Quyền riêng tư](#quyền-riêng-tư)
- [Xử lý sự cố](#xử-lý-sự-cố)
- [Kiểm thử](#kiểm-thử)
- [Ghi công](#ghi-công)

---

## Vì sao tiết kiệm token
Đo trên máy của một lập trình viên (746 agent, 30 ngày tính đến 26/12/2026, mỗi lượt trả lời chỉ đếm một lần): **khoảng 99% token là đọc lại ngữ cảnh**, 3,4 tỷ token đọc lại so với 27 triệu token viết ra. Mỗi lần gọi tool, agent đọc lại toàn bộ hội thoại, nên chi phí ≈ *số bước × độ dài ngữ cảnh*. Agent chạy dài, log lệnh dài và ảnh cỡ lớn là tốn nhất.

| Cách giảm | Làm thế nào |
|---|---|
| Ít bước mỗi agent | Mỗi agent làm một việc, **tối đa 60 lần gọi tool**; việc lặp thì viết script |
| Kết quả tool ngắn | `quiet-run.sh` chỉ giữ phần cuối, dòng khớp và exit code |
| Ít ảnh, ảnh nhỏ | `peek-image.sh` thu ảnh về bản xem trước ~768 px trước khi agent nhìn |
| Agent sống ngắn | Bàn giao cho agent mới khi ngữ cảnh khoảng **100K token** |
| Model rẻ cho việc thường | Sonnet hoặc Haiku thay vì Opus; Opus chỉ dùng để thiết kế và soát cuối |

## Có gì bên trong

### 5 agent theo vai trò
| Agent | Model | Dùng cho |
|---|---|---|
| `crew-arch` | Opus · cao | Thiết kế, an toàn dữ liệu, lỗi lạ, soát cuối |
| `crew-dev` | Sonnet · vừa | Viết code theo spec, test trước |
| `crew-art` | Sonnet · vừa | Quy trình ảnh/video, cắt sprite sheet |
| `crew-run` | Haiku · thấp | Build, test, chạy script, dọn file |
| `crew-check` | Sonnet · thấp | Chỉ đọc: soát diff, ảnh, kết quả test |

Agent nào cũng có sẵn luật: lệnh ồn chạy qua `quiet-run.sh`, ảnh qua `peek-image.sh`, grep trước khi đọc, gộp lệnh, bàn giao ở khoảng 100K ngữ cảnh. Thêm vào đó, mỗi vai có kỷ luật riêng:
- **`crew-dev` viết test trước**: viết test thấy nó đỏ đúng lý do, sửa ít nhất để xanh, dọn code khi vẫn xanh, không bao giờ nới test cho qua. Báo cáo kèm dòng đỏ và lần chạy xanh.
- **`crew-arch` tìm nguyên nhân gốc trước khi sửa**: tái hiện lỗi, xem thay đổi gần đây, lần ngược giá trị sai, thử từng giả thuyết, sửa tận gốc kèm test tái hiện, sửa hỏng 3 lần thì dừng lại xem lại thiết kế.
- **`crew-check` soát hai lớp**: trước hết diff có làm đúng và đủ yêu cầu không (không thiếu, không thừa), sau đó mới tới chất lượng (trường hợp biên, xử lý lỗi, bảo mật, test có kiểm tra thật). Kết luận: `Spec: PASS|FAIL`, `Quality: PASS|FAIL`, tối đa 5 lỗi kèm `file:dòng` và mức độ.

### Skill `go` (`/crew:go`)
1. **Chia việc**: mỗi agent một kết quả, ≤ 60 lần gọi tool; việc độc lập chạy song song (tối đa 4, mỗi agent giữ file riêng, **mỗi agent viết code có git worktree riêng**, chỉ gộp lại khi đã qua bước kiểm tra).
2. **Giao việc**: chọn agent rẻ nhất làm được (bảng trên).
3. **Báo cáo trước khi chạy**: kế hoạch được ghi ra `plans/<lần chạy>/plan.md`, mỗi việc có đề bài ngắn gồm 2 đến 8 bước. Một script kiểm tra trước: thiếu bước, quá 60 lần gọi tool, hai việc chạy song song cùng sửa một file, quá 4 agent một lúc. Script cũng ước tính token từ lịch sử agent của chính bạn, luôn kèm số mẫu. Đạt thì chạy luôn, có cảnh báo thì hỏi trước.
4. **Bước kiểm tra**: script `crew-verify.mjs` tự chạy các lệnh kiểm tra ghi trong đề bài và lưu exit code vào `verify.json`. `crew-close.mjs` không cho đánh dấu "xong" nếu chưa có lần đạt mới nhất, kể cả khi file của việc đó bị sửa sau lúc kiểm tra. Việc không lệnh nào kiểm được (bài viết, thiết kế) thì `crew-check` chấm điểm, tối đa 3 vòng. Đạt chỉ chứng minh đúng những gì lệnh kiểm tra có kiểm.
5. **Chỉ nâng model khi thất bại**: Haiku hỏng 2 lần thì chuyển Sonnet; Sonnet hỏng 2 lần thì chuyển `crew-arch`.
6. **Báo một lần** mỗi đợt, kèm lệnh, exit code, kết luận soát và vài con số chất lượng (`crew-stats.mjs`: bao nhiêu việc đạt ngay lần kiểm đầu, tốn bao nhiêu token cho mỗi việc đạt).

Có 5 **playbook** ngắn (làm rõ đề bài, code, ảnh, game, marketing), chỉ việc nào đúng loại mới đọc.

### Thiết lập project (`/crew:setup`)
Một script tự nhận ra stack, trình quản lý gói, lệnh test/build/lint/typecheck và các thư mục chính. Nó chỉ đọc một danh sách file cấu hình cố định, không đọc `.env` hay nội dung script, và không tốn token của model.

**Hỏi trước rồi mới ghi** (khác bản 1.4 là ghi ngay). Bạn xem trước, rồi chọn thêm tất cả, một phần hoặc không thêm gì:

| Mục | File | Là gì |
|---|---|---|
| `context` | `.claude/crew-context.md` | Thông tin project cho agent đọc, khỏi phải dò lại |
| `claude-md` | `CLAUDE.md` | File khởi đầu, chỉ tạo khi bạn chưa có |
| `lessons` | `.claude/crew-lessons.md` | Ghi chú ngắn về lỗi không nên lặp lại, tối đa 15 |

File bạn đã có thì giữ nguyên; ngoại lệ duy nhất là file context do setup tạo mà bạn chưa sửa, setup có thể cập nhật nó. File bài học chỉ nằm trên máy bạn: nó được thêm vào file exclude cục bộ của git (`.git/info/exclude`), không đụng `.gitignore`.

### Hook SessionStart
In 4 dòng nhắc luật giao việc lúc mở phiên, `/clear` và sau compact. Tắt bằng `CREW_HOOK=off`.

### Trang theo dõi (`/crew:watch`)
Trang chỉ đọc tại http://localhost:4790, xem mọi agent trên máy theo thời gian thực. Xem [Trang theo dõi](#trang-theo-dõi).

## Cài đặt
```
/plugin marketplace add kingkongqn4444/agent-crew
/plugin install crew@agent-crew
```
Sau đó thoát Claude Code rồi mở lại (`/exit`, rồi `claude`). Kiểm tra bằng `claude plugin list`, thấy `crew@agent-crew ✔ enabled` là được.

**Cập nhật** lên bản mới nhất:
```
claude plugin marketplace update agent-crew
claude plugin update crew@agent-crew
```
Rồi mở lại Claude Code.

**Yêu cầu:** Claude Code có hỗ trợ plugin; Node.js 18+ cho trang theo dõi; ImageMagick (`magick`) không bắt buộc, trên macOS sẽ dùng `sips` (không cắt được ảnh).

## Lớp bảo vệ
Cài plugin là có sẵn 2 hook. Muốn tắt cái nào thì đặt biến trước khi mở Claude Code, ví dụ `CREW_SAFETY_GUARD=off claude`.

| Lớp | Chặn gì | Cách tắt |
|---|---|---|
| Chặn lúc khởi chạy | Chạy một việc trong kế hoạch (prompt bắt đầu bằng `Run: … plan.md U<n>`) khi kế hoạch chưa được kiểm tra, kiểm tra bị lỗi, hoặc đã sửa sau đó. Thông báo kèm luôn lệnh cần chạy. | `CREW_LAUNCH_GUARD=off` |
| Chặn thao tác nguy hiểm | **Chỉ với agent của crew**: đọc file bí mật (`.env`, khóa), push hoặc publish, xóa cả thư mục ngoài project, lệnh git làm mất việc đang làm, `DROP`/`TRUNCATE`, và tự ghi bằng chứng "đã đạt" cho mình | `CREW_SAFETY_GUARD=off` |

Phiên Claude của chính bạn không bao giờ bị lớp thứ hai chặn: khi bạn yêu cầu push hay deploy, phiên chính sẽ làm.

### Giới hạn của lớp chặn thao tác nguy hiểm
Nó chặn được **nhầm lẫn, không chặn được kẻ cố ý phá**. Nó chỉ đọc câu lệnh, nên không thấy được:
- script tự đọc `.env`;
- bên trong một script hay target của `make` làm gì (`deploy.sh`, `make deploy` chỉ bị chặn nhờ cái tên);
- lệnh gửi qua `ssh` hoặc `docker exec`;
- câu SQL nằm trong file `.sql`;
- việc xóa file của `rsync --delete`;
- công cụ ngoài Bash, Read, Edit, Write, Grep (ví dụ công cụ MCP).

File trong thư mục tạm (ngoài project) không bị coi là bí mật. **Máy không có Node thì không có lớp bảo vệ nào.** Muốn cô lập thật sự, hãy dùng sandbox và luật phân quyền của Claude Code. Bạn có thể thêm đoạn này vào `.claude/settings.json` (nó áp dụng cả cho phiên của bạn, và không ngăn được script tự đọc file):

```json
{
  "permissions": {
    "deny": ["Read(./.env)", "Read(./.env.*)", "Read(./**/*.pem)", "Read(./**/*.key)"]
  }
}
```

## Cách dùng
| Gõ | Làm gì |
|---|---|
| `/crew:go <việc cần làm>` | Chia việc lớn cho cả đội, tự chọn model rẻ nhất phù hợp, xong báo một lần |
| `/crew:setup` | Chạy một lần mỗi project: ghi stack và lệnh test/build cho agent dùng chung |
| `/crew:watch` | Mở trang theo dõi agent |
| "dùng crew-dev …" | Viết code theo yêu cầu (Sonnet) |
| "dùng crew-run …" | Chạy test, sửa lỗi dễ, dọn file (Haiku, rẻ nhất) |
| "dùng crew-check …" | Soát ảnh/code, trả lời ngắn (Sonnet, chỉ đọc) |
| "dùng crew-art …" | Chạy quy trình hình ảnh/video (Sonnet) |
| "dùng crew-arch …" | Việc khó: thiết kế, lỗi lạ, soát cuối (Opus) |

Ví dụ: `/crew:go làm trang thanh toán theo docs/payment-plan.md, có test`

## Trang theo dõi
`/crew:watch` chạy một server Node nhỏ ở **127.0.0.1:4790** và mở trang. Trang tự cập nhật mỗi 3 giây, xem được mọi project Claude Code trên máy.

Trang có hai chế độ, chuyển ở đầu trang (trình duyệt nhớ lựa chọn, hoặc dùng `?view=simple` / `?view=full`):
- **Đơn giản** (mặc định): một cột. Một câu cho biết công việc đang tới đâu, bên dưới mỗi việc một dòng. Việc đang chạy hoặc đang kẹt được mở sẵn; bấm vào việc khác để xem các bước, hoặc bấm *Xem agent đã làm gì* để đọc nhật ký.
- **Chi tiết**: toàn bộ phần dưới đây, dành cho ai cần xem token, dòng thời gian và nhiều phiên cùng lúc. [Video bản cũ](docs/dashboard.mp4).

- **Đầu trang**: đèn trạng thái (xanh: ổn định, vàng: có agent dừng giữa chừng, đỏ: mất kết nối server); nút **EN / VI** (trình duyệt nhớ lựa chọn, hoặc dùng `?lang=vi`; mặc định tiếng Anh); khung giờ 3, 6 hoặc 24 giờ.
- **Cột trái**: lọc theo trạng thái (tất cả, đang chạy, im lặng, đã dừng, đã xong, có cảnh báo); **danh sách crew** là các phiên Claude chính nhóm theo project, chỉ hiện phiên có gọi agent hoặc đang làm. Bấm một phiên để cả trang chỉ hiện phiên đó.
- **Giữa**: **báo cáo lần chạy** hiện kế hoạch *trước khi* agent chạy, mỗi việc có agent, file, token ước tính và các bước, bước được tick ngay trong lúc agent làm, kèm dòng "đang làm gì"; ô số liệu (tổng, đang chạy, im lặng, đã dừng, đã xong, token đọc lại, giới hạn tài khoản 5 giờ / tuần); **bản đồ điều phối** (phiên chính nối dây tới các thẻ agent, dây đang chạy có hiệu ứng chảy, thẻ ghi vai trò, model, thời gian, lượt công cụ, token đọc và thanh lượt công cụ trên ngưỡng 60); chế độ **Danh sách** chia làn đang chạy / im lặng / đã dừng / xong, agent con thụt vào dưới agent cha; danh sách **đã xong**.
- **Cột phải**: **chi tiết tác vụ** (lượt công cụ, token, ngữ cảnh, giờ bắt đầu, cảnh báo, 5 thao tác gần nhất); **nhật ký agent** ghi bằng lời dễ hiểu, gom theo từng bước, lỗi đưa lên đầu, kèm tab đề bài, báo cáo cuối và dữ liệu thô; **hoạt động gần đây**.
- **Từng agent đã làm gì** (cuộn xuống): mỗi agent một dòng gồm trạng thái, tin nhắn gần nhất và thời gian chạy; bấm vào để đọc nhật ký. Token, model và dòng thời gian nằm trong mục **Số liệu kỹ thuật** gập sẵn.
- **Phiên chính và cảnh báo**: phiên chính trong 30 phút qua kèm ước tính % giới hạn; **cảnh báo lãng phí token** (quá 100K không bàn giao, quá 60 bước, 3+ kết quả lệnh dài, 2+ ảnh cỡ lớn) xếp theo token đọc lại; dòng thời gian; token viết theo model; ngữ cảnh agent đang chạy.

**Ý nghĩa các con số**
- *Trạng thái bước* lấy từ agent và bước kiểm tra, không đoán:

  | Trạng thái | Nghĩa |
  |---|---|
  | chưa làm | Chưa có báo cáo |
  | đang làm | Bước mà agent nói đang làm |
  | agent báo xong | Agent đã qua bước đó hoặc báo xong, chưa ai kiểm tra |
  | đã kiểm chứng | Việc đã qua bước kiểm tra và có ghi bằng chứng |
  | lỗi / kẹt | Agent báo lỗi, hoặc việc bị chặn |

  Agent báo tiến độ bằng cách ghi `[3/5]` ở đầu mô tả lệnh vốn đã phải viết, nên gần như không tốn thêm token. Agent không ghi thì trang chỉ hiện hoạt động, không tự tính tiến độ.
- *Im lặng* nghĩa là 10 phút không có gì mới: có thể đang chạy lệnh dài, cũng có thể đã chết; trang ghi rõ đang chờ gì. *Đã dừng* chỉ hiện khi Claude Code báo agent bị tắt hoặc lỗi.
- *Không rõ kết quả* ở lần chạy test nghĩa là exit code bị che, ví dụ `npm test | tail`.
- *Thanh trên thẻ* là lượt công cụ đã dùng trên ngưỡng 60, không phải % công việc.
- *Token đọc* là phần đọc lại ngữ cảnh, chi phí thật; *token viết* là phần agent viết ra.
- *Giới hạn tài khoản* lấy từ file cache (`ck-usage-limits-cache.json` trong thư mục tạm) do hook status line ghi. Không có file này thì trang hiện tỷ lệ dùng của từng phiên trên máy. Trang không gọi API nào.

**Tham số server**
| Tham số | Mặc định | Ý nghĩa |
|---|---|---|
| `--port` | `4790` | Cổng (luôn 127.0.0.1) |
| `--hours` | `24` | Đọc transcript trong bao nhiêu giờ |
| `--plan` | kế hoạch đang chạy, nếu không thì `plans/*/plan.md` mới nhất | File kế hoạch cho báo cáo lần chạy |
| `--only-this-project` | tắt | Chỉ đọc project hiện tại |

## Script tiết kiệm token
```bash
# Ghi toàn bộ output vào file log; chỉ in phần cuối, dòng khớp -g và exit code.
quiet-run.sh [-n SỐ_DÒNG] [-g REGEX] -- npm test

# In đường dẫn ảnh JPEG xem trước (mặc định 768 px), có thể cắt vùng.
peek-image.sh duong/dan/anh.png [maxPx] [WxH+X+Y]
```
Log và ảnh xem trước nằm ở `$AGENT_CREW_TMP` (mặc định `$TMPDIR/agent-crew`).

## Cấu hình
| Biến | Tác dụng |
|---|---|
| `CREW_HOOK=off` | Tắt hook nhắc luật |
| `CREW_LAUNCH_GUARD=off` | Tắt [lớp chặn lúc khởi chạy](#lớp-bảo-vệ) |
| `CREW_SAFETY_GUARD=off` | Tắt [lớp chặn thao tác nguy hiểm](#lớp-bảo-vệ) |
| `AGENT_CREW_TMP` | Thư mục log của `quiet-run.sh` và ảnh của `peek-image.sh` |
| `AGENT_CREW_PROJECT` | Thư mục project mà trang theo dõi coi là "project này" |

## Quyền riêng tư
Trang theo dõi chỉ đọc transcript cục bộ của Claude Code (`~/.claude/projects/...`) và file cache giới hạn. Chỉ nghe ở 127.0.0.1, không gửi gì ra ngoài, không sửa được gì.

## Xử lý sự cố
- **Cài xong không thấy `/crew:watch` hay agent**: thoát Claude Code rồi mở lại, kiểm tra `claude plugin list`.
- **Cổng 4790 đã bị dùng**: có thể trang đang chạy rồi, mở http://localhost:4790, hoặc chạy thêm với `--port 4791`.
- **Thiếu project trong danh sách crew**: chỉ hiện phiên có gọi agent hoặc đang làm trong khung giờ đã chọn. Thử khung 24 giờ.
- **Giới hạn tài khoản hiện "?"**: không tìm thấy file cache, trang hiện tỷ lệ theo phiên thay thế.

## Kiểm thử
Bộ test 248 ca chạy bằng test runner có sẵn của Node, không cần cài gì:
```bash
npm test
```
Bao gồm luật cảnh báo lãng phí, đọc transcript, server chạy thật đầu-cuối (trên `HOME` giả, không đụng phiên thật), cả hai ngôn ngữ của trang, các script, 2 lớp bảo vệ, bước kiểm tra, setup, playbook, hook, cấu trúc plugin và luật của từng vai (test trước, nguyên nhân gốc, soát hai lớp, worktree). Danh sách từng ca: [docs/test-cases.md](docs/test-cases.md). CI chạy trên Ubuntu (Node 18, 20, 22) và macOS mỗi lần push.

## Ghi công
Chỉ lấy ý tưởng từ các dự án dưới đây rồi viết lại theo cách của mình, không chép mã hay văn bản.

| Nguồn | Tác giả | Giấy phép |
|---|---|---|
| [superpowers](https://github.com/obra/superpowers) | Jesse Vincent | MIT |
| ECC (prompt-optimizer của YannJY02) | Affaan Mustafa | MIT |
| Skill `ai-artist` và `copywriting` của ClaudeKit | ClaudeKit | MIT, theo khai báo ở đầu file |
| Skill `pixelfx` của ClaudeKit (phương pháp của Hugo Duprez) | ClaudeKit | MIT, theo khai báo ở đầu file |

Giấy phép: MIT
