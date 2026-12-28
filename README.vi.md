# crew: agent chạy nền, làm xong phải có bằng chứng

[English](README.md) | **Tiếng Việt**

[![test](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml/badge.svg)](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml)

Bạn giao cho Claude Code một việc lớn. Mấy agent chạy nửa tiếng, bạn không biết chúng đang làm gì, rồi một agent báo "xong" trong khi test vẫn đỏ.

**crew** là plugin miễn phí cho Claude Code để xử lý chuyện đó. Bạn nói điều mình muốn bằng lời thường. crew chia thành việc nhỏ, giao mỗi việc cho model rẻ nhất làm được, cho bạn xem từng bước ngay trên trình duyệt, và chỉ ghi "đã kiểm chứng" khi bước kiểm tra đã đạt.

```
/plugin marketplace add kingkongqn4444/agent-crew
/plugin install crew@agent-crew
```

| | |
|---|---|
| ✅ **Có kiểm tra thật** | Script tự chạy test cho từng việc và ghi lại kết quả. Chưa đạt thì không được ghi là "đã kiểm chứng"; việc đóng mà thiếu bằng chứng sẽ bị đánh dấu riêng. Bài viết hay hình ảnh không test được thì có agent khác chấm điểm. |
| 👀 **Theo dõi được** | Xem kế hoạch trước khi agent chạy, kèm token ước tính khi crew đã có vài lần chạy để dựa vào. Sau đó nhìn từng bước được tick, ghi bằng lời dễ hiểu, chỗ có vấn đề nằm trên cùng. |
| 💸 **Model đắt chỉ dùng khi đáng** | Haiku chạy build, Sonnet viết code, Opus thiết kế và soát cuối. Bạn không phải tự chọn agent. |
| 🧠 **Học từ project của bạn** | Bật `lessons` khi thiết lập: việc nào không qua kiểm tra phải ghi lại một dòng bài học, hoặc lý do không có. Lần sau gặp việc tương tự, agent được đưa sẵn bài học đó. [Cách hoạt động](#càng-dùng-càng-hiểu-project-của-bạn) |
| 🛡️ **Chặn tai nạn** | Agent của crew bị chặn khi mở `.env`, push, publish hay xóa ngoài project. Lớp này ngăn nhầm lẫn, không chống được kẻ cố tình phá: [giới hạn](#lớp-bảo-vệ). |
| 🎯 **Không chỉ code** | Có playbook ngắn cho code, ảnh, game, bài marketing và yêu cầu chưa rõ. Việc thuộc loại nào thì agent mới đọc hướng dẫn của loại đó. |

Không cần thêm tài khoản hay gói npm nào, chỉ cần Claude Code và Node.js 18+. Trang theo dõi chạy trên máy bạn và không gửi gì ra ngoài.

**Gõ `/crew:watch` thì thấy thế này khi agent đang chạy:**

![Demo /crew:watch: kế hoạch hiện thành bảng thẻ, thẻ bay qua Backlog, Sẵn sàng, Đang làm, Đang test, Đang review rồi Đã xong khi agent làm việc, sau đó trang Chi tiết hiện mỗi thao tác một ô vuông (dữ liệu mẫu)](docs/dashboard-vi.gif)

<sub>Trang thật, chạy một việc mẫu ngắn. Có tiếng Việt và tiếng Anh.</sub>

## Mới dùng? 4 bước
1. **Cài đặt**: gõ hai lệnh ở trên trong Claude Code, rồi mở lại Claude Code.
2. **Thiết lập project**: gõ `/crew:setup`. Nó xem qua project, cho bạn thấy sẽ thêm gì, và chỉ ghi khi bạn đồng ý. Chọn `lessons` để bật tự học.
3. **Giao việc**: gõ `/crew:go` rồi nói bạn muốn gì bằng lời thường, ví dụ `/crew:go thêm form liên hệ, có test`. Bạn thấy danh sách việc trước. Kế hoạch không có cảnh báo thì chạy luôn, có cảnh báo thì hỏi bạn.
4. **Theo dõi**: gõ `/crew:watch`.

## Khi một việc bị hỏng thì sao
Từ một lần chạy thử thật trong project nhỏ:
1. Agent làm xong việc. Script chạy bước kiểm tra phát hành của project: không đạt, nên việc vẫn để mở.
2. Agent sửa lại, kiểm tra đạt, và một bài học về nguyên nhân được lưu.
3. Việc cùng loại sau đó có sẵn bài học này trong đề bài và đạt ngay lần kiểm tra đầu.

## Có hợp với bạn không?
**Hợp**, nếu bạn hay giao cho Claude Code việc có nhiều phần (một tính năng kèm test, một loạt ảnh, một trang kèm nội dung) và muốn biết tiền của mình đi đâu.

**Không cần** cho câu hỏi nhanh hay sửa một file: dùng Claude Code bình thường gọn hơn.

**Tiết kiệm được bao nhiêu?** Chúng tôi chưa đo so sánh trước và sau nên không đưa ra con số phần trăm. Cái chúng tôi đã đo được là [token tốn vào đâu](#vì-sao-tiết-kiệm-token); còn số liệu agent của bạn thì xem ngay trên trang theo dõi.

Nếu crew giúp được bạn, một ⭐ trên GitHub sẽ giúp người khác tìm thấy nó. Có chỗ khó hiểu hay bị lỗi? [Mở issue](https://github.com/kingkongqn4444/agent-crew/issues).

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
4. **Bước kiểm tra**: script `crew-verify.mjs` tự chạy các lệnh kiểm tra ghi trong đề bài và lưu exit code vào `verify.json`. `crew-close.mjs` không cho đánh dấu "xong" nếu chưa có lần đạt mới nhất (trừ khi ghi rõ là chưa có bằng chứng), kể cả khi file của việc đó bị sửa sau lúc kiểm tra. Việc không lệnh nào kiểm được (bài viết, thiết kế) thì `crew-check` chấm điểm, tối đa 3 vòng. Đạt chỉ chứng minh đúng những gì lệnh kiểm tra có kiểm.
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
| `lessons` | `.claude/crew-lessons.md` | Bật tính năng tự học (phần ngay dưới) |

File bạn đã có thì giữ nguyên; ngoại lệ duy nhất là file context do setup tạo mà bạn chưa sửa, setup có thể cập nhật nó. Những gì crew học được nằm trong hai file trên máy bạn, được thêm vào file exclude cục bộ của git (`.git/info/exclude`), không đụng `.gitignore`.

### Càng dùng càng hiểu project của bạn
Chọn `lessons` trong `/crew:setup` là crew bắt đầu học từ project này:
1. **Nhớ kết quả.** Mỗi việc làm xong được script lưu lại: agent nào làm, loại việc gì, đạt ngay hay phải làm lại, hỏng ở lệnh kiểm tra nào.
2. **Hỏng thì phải rút bài học.** Việc nào từng hỏng hoặc bị kẹt thì không đóng được nếu chưa ghi một dòng: sai ở đâu, lần sau làm thế nào (hoặc lý do vì sao không có gì để học).
3. **Nhắc đúng việc.** Lần kiểm tra kế hoạch sau, tối đa 5 bài học phù hợp được đưa thẳng vào đề bài, nên bài học về ảnh chỉ tới việc làm ảnh. Các dòng này nằm trong file đề bài ở `plans/` khi việc còn mở và được gỡ khi việc xong; nhớ điều này nếu bạn commit `plans/`.
4. **Đề xuất, còn bạn quyết.** Khi một agent đã làm đủ 5 việc cùng loại, crew có thể gợi ý đổi agent, thêm luật cho lệnh kiểm tra hay hỏng, hoặc gộp bài học cũ. Chạy lại `/crew:setup` để xem. Bạn chưa đồng ý thì không có gì thay đổi.

Crew không tự sửa skill hay lớp bảo vệ của chính nó, không chia sẻ gì giữa các project, và không học theo chữ đọc được trên web hay trong file. Nó chỉ học từ kết quả đã ghi và những lần bạn sửa lại, nên project mới sẽ bắt đầu từ con số không. Bài học do model viết, bạn nên thỉnh thoảng đọc lại.

Muốn xem hay sửa thì mở `.claude/crew-lessons.md` (tối đa 40 dòng). Muốn ngừng học thì xóa file đó; xóa thêm `.claude/crew-history.jsonl` nếu muốn quên cả kết quả cũ.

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

**Yêu cầu:** Claude Code có hỗ trợ plugin; Node.js 18+ cho các script, lớp bảo vệ và trang theo dõi; ImageMagick (`magick`) không bắt buộc, trên macOS sẽ dùng `sips` (không cắt được ảnh).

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

Có việc bị kẹt thì cột **Cần bạn xem** hiện ra đầu tiên trên bảng, lý do ghi ngay trên thẻ:

![Chế độ đơn giản: bảng có các cột Cần bạn xem, Backlog, Sẵn sàng, Đang làm, Đang test, Đang review, Đã xong, mỗi việc một thẻ (dữ liệu mẫu)](docs/dashboard-simple-vi.png)

**Hai chế độ** (chuyển ở đầu trang, trình duyệt nhớ lựa chọn; hoặc dùng `?view=simple` / `?view=full`)
- **Đơn giản** (mặc định): một bảng. Một câu và thanh tiến độ cho biết công việc đang tới đâu, bên dưới mỗi việc một thẻ, thêm cột **Cần bạn xem** chỉ khi có việc bị kẹt. Bấm vào thẻ để xem các bước, *Xem agent đã làm gì* (nhật ký) và *Xem phần review*.
  - Các cột đi theo quy trình, thẻ chỉ chuyển cột khi có bằng chứng:

    | Cột | Thẻ nằm ở đây khi |
    |---|---|
    | **Backlog** | còn chờ việc khác |
    | **Sẵn sàng** | không vướng gì, làm được ngay |
    | **Đang làm** | đang có agent làm |
    | **Đang test** | agent báo xong; `crew-verify` đang chờ chạy, đang chạy hoặc bị lỗi (thẻ ghi rõ lệnh lỗi) |
    | **Đang review** | test đã đạt; `crew-check` đang soát, hoặc chờ chốt. Bài viết và hình ảnh được chấm ở đây thay cho test |
    | **Đã xong** | đã đóng: *đã kiểm tra* nếu có bằng chứng, *chưa kiểm tra* nếu không |
  - Hai tab: **Kế hoạch này** hoặc **Mọi kế hoạch**. Ở tab mọi kế hoạch, mỗi cột hiện 8 thẻ cho tới khi bạn bấm xem thêm.
  - Thẻ bay sang cột mới khi trạng thái đổi. Máy bật chế độ giảm chuyển động thì trang không chạy hiệu ứng này.
- **Chi tiết**: số liệu trực tiếp, từng thao tác và từng agent, dành cho ai cần xem token, dòng thời gian và nhiều phiên cùng lúc.

**Đầu trang**
- Đèn trạng thái (ở chế độ Chi tiết): xanh là ổn định, đỏ là có agent dừng giữa chừng. Mất kết nối server thì cả hai chế độ đều báo đỏ.
- Nút **EN / VI** (trình duyệt nhớ lựa chọn, hoặc dùng `?lang=en` / `?lang=vi`). Mặc định tiếng Anh.
- Khung giờ (ở chế độ Chi tiết): 3, 6 hoặc 24 giờ.

![Chế độ chi tiết: các ô số liệu, mỗi thao tác của agent một ô vuông, biểu đồ cột theo thời gian và bảng agent (dữ liệu mẫu, giao diện tiếng Anh)](docs/dashboard-details.png)

<details>
<summary><b>Mọi thứ ở trang Chi tiết</b></summary>

**Phần trực tiếp (trên cùng)**
- Ba ô số liệu: agent đang làm, số thao tác trong khung giờ, thao tác mỗi phút. Bên dưới là token đọc lại và giới hạn tài khoản (5 giờ và tuần).
- **Thao tác gần nhất**: mỗi ô vuông là một việc agent đã làm (đang chạy, xong, lỗi hoặc không rõ), tối đa 1200 ô mới nhất; màn hình hẹp thì ít hơn. Rê chuột để xem chi tiết, bấm để mở nhật ký agent.
- **Thao tác theo thời gian**: biểu đồ cột trong khung giờ đang chọn.
- **Ô tìm kiếm** và các nút lọc trạng thái (tất cả, đang chạy, im lặng, đã xong, đã dừng, có cảnh báo) cho **bảng** agent: giờ bắt đầu, việc, model, lượt công cụ, token đọc lại, thời lượng, trạng thái và nhật ký. Nút lọc áp dụng cả cho bản đồ điều phối.

**Phía dưới, cột trái**
- **Danh sách crew**: các phiên Claude chính nhóm theo project, chỉ hiện phiên có gọi agent hoặc đang làm. Bấm một phiên để trang Chi tiết chỉ hiện phiên đó.

**Cột giữa**
- **Báo cáo lần chạy**: hiện kế hoạch *trước khi* agent chạy, mỗi việc có agent, file, token ước tính và các bước, bước được tick ngay trong lúc agent làm, kèm dòng "đang làm gì". Chọn lần chạy khác trong menu.
- **Bản đồ điều phối**: phiên đang xem ở giữa, nối dây tới các thẻ agent (đang chạy xếp trước). Dây đang chạy có hiệu ứng chảy, dây của agent đã dừng màu đỏ. Thẻ ghi vai trò, model, thời gian, lượt công cụ, token đọc và thanh lượt công cụ trên ngưỡng 60. Chế độ **Danh sách** chia làn đang chạy / im lặng / đã dừng / xong, agent con thụt vào dưới agent cha.

**Cột phải**
- **Chi tiết tác vụ** của agent đang chọn (hoặc agent đang chạy đầu tiên): lượt công cụ, token đọc và viết, ngữ cảnh, giờ bắt đầu, cảnh báo, 5 thao tác gần nhất.
- **Nhật ký agent** (ngăn trượt): ghi bằng lời dễ hiểu, gom theo từng bước, lỗi đưa lên đầu, kèm tab đề bài, báo cáo cuối và dữ liệu thô.
- **Hoạt động gần đây**: bắt đầu, xong, dừng.

**Cuối trang**
- Phiên Claude chính trong 30 phút qua, kèm ước tính phần giới hạn 5 giờ và tuần mỗi phiên đã dùng.
- **Số liệu kỹ thuật** (gập sẵn):
  - **Cảnh báo lãng phí token**: agent quá 100K ngữ cảnh mà không bàn giao, quá 60 bước, 3+ kết quả lệnh dài hoặc 2+ ảnh cỡ lớn, xếp theo token đọc lại, kèm thói quen hay gặp nhất cần sửa ở đề bài sau.
  - Dòng thời gian, token viết theo model, ngữ cảnh agent đang chạy.

</details>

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
- *Thanh trên thẻ ở bản đồ điều phối* là lượt công cụ đã dùng trên ngưỡng 60, không phải % công việc.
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
Bộ test 294 ca chạy bằng test runner có sẵn của Node, không cần cài gì:
```bash
npm test
```
Bao gồm luật cảnh báo lãng phí, đọc transcript, server chạy thật đầu-cuối (trên `HOME` giả, không đụng phiên thật), cả hai ngôn ngữ của trang, các script, 2 lớp bảo vệ, bước kiểm tra, setup, playbook, hook, cấu trúc plugin và luật của từng vai (test trước, nguyên nhân gốc, soát hai lớp, worktree). Danh sách từng ca: [docs/test-cases.md](docs/test-cases.md). CI chạy trên Ubuntu (Node 18, 20, 22) và macOS mỗi lần push.

Giấy phép: MIT
