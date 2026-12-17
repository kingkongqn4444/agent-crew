# crew: đội agent rẻ và nhanh cho Claude Code

[English](README.md) | **Tiếng Việt**

[![test](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml/badge.svg)](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml)

Plugin Claude Code giúp chạy nhiều agent nền **rẻ** mà không mất chất lượng hay tốc độ. Gồm 5 agent theo vai trò (đã chọn sẵn model và mức suy nghĩ), skill điều phối có bước kiểm tra trước khi báo xong, 2 script tiết kiệm token, hook nhắc luật sống sót qua compact, và trang theo dõi agent chạy trên máy (tiếng Anh và tiếng Việt).

![Trang theo dõi agent (dữ liệu mẫu)](docs/dashboard-en.png)

<sub>Ảnh chụp bằng dữ liệu mẫu. Bấm **VI** trên đầu trang để chuyển sang tiếng Việt.</sub>

---

## Mục lục
- [Vì sao tiết kiệm token](#vì-sao-tiết-kiệm-token)
- [Có gì bên trong](#có-gì-bên-trong)
- [Cài đặt](#cài-đặt)
- [Cách dùng](#cách-dùng)
- [Trang theo dõi](#trang-theo-dõi)
- [Script tiết kiệm token](#script-tiết-kiệm-token)
- [Cấu hình](#cấu-hình)
- [Quyền riêng tư](#quyền-riêng-tư)
- [Xử lý sự cố](#xử-lý-sự-cố)
- [Kiểm thử](#kiểm-thử)

---

## Vì sao tiết kiệm token
Đo trên một dự án thật (36 agent): **khoảng 99% token là đọc lại ngữ cảnh**, 1,09 tỷ token đọc lại so với 5,4 triệu token viết ra. Mỗi lần gọi tool, agent đọc lại toàn bộ hội thoại, nên chi phí ≈ *số bước × độ dài ngữ cảnh*. Agent chạy dài, log lệnh dài và ảnh cỡ lớn là tốn nhất.

| Cách giảm | Làm thế nào |
|---|---|
| Ít bước mỗi agent | Mỗi agent làm một việc, **tối đa 60 lần gọi tool**; việc lặp thì viết script |
| Kết quả tool ngắn | `quiet-run.sh` chỉ giữ phần cuối, dòng khớp và exit code |
| Ít ảnh, ảnh nhỏ | `peek-image.sh` thu ảnh về bản xem trước ~768 px trước khi agent nhìn |
| Agent sống ngắn | Bàn giao cho agent mới khi ngữ cảnh khoảng **100K token** |
| Model rẻ cho việc thường | Sonnet hoặc Haiku thay vì Opus; Opus chỉ dùng để thiết kế và soát cuối |

## Có gì bên trong

### 5 agent theo vai trò
| Agent | Model / mức suy nghĩ | Quyền | Dùng cho |
|---|---|---|---|
| `crew-arch` | Opus / cao | đọc + ghi | Thiết kế hệ thống, an toàn dữ liệu, toán khó, quy trình làm lần đầu, lỗi lạ (tìm nguyên nhân gốc trước khi sửa), soát cuối |
| `crew-dev` | Sonnet / vừa | đọc + ghi | Viết code theo spec hoặc kế hoạch, **viết test trước**: tính năng, UI, API |
| `crew-art` | Sonnet / vừa | đọc + ghi | Quy trình hình ảnh: tạo ảnh/video, cắt sprite sheet, chuyển định dạng |
| `crew-run` | Haiku / thấp | đọc + ghi | Build, chạy test, sửa lỗi dễ, chạy script, dọn file |
| `crew-check` | Sonnet / thấp | **chỉ đọc** | Soát diff hai lớp (đúng yêu cầu, rồi chất lượng), soát ảnh, kết quả test; trả lời ngắn `PASS` / `FAIL` |

Agent nào cũng có sẵn luật: lệnh ồn chạy qua `quiet-run.sh`, ảnh qua `peek-image.sh`, grep trước khi đọc, gộp lệnh, bàn giao ở khoảng 100K ngữ cảnh. Thêm vào đó, mỗi vai có kỷ luật riêng:
- **`crew-dev` viết test trước**: viết test thấy nó đỏ đúng lý do, sửa ít nhất để xanh, dọn code khi vẫn xanh, không bao giờ nới test cho qua. Báo cáo kèm dòng đỏ và lần chạy xanh.
- **`crew-arch` tìm nguyên nhân gốc trước khi sửa**: tái hiện lỗi, xem thay đổi gần đây, lần ngược giá trị sai, thử từng giả thuyết, sửa tận gốc kèm test tái hiện, sửa hỏng 3 lần thì dừng lại xem lại thiết kế.
- **`crew-check` soát hai lớp**: trước hết diff có làm đúng và đủ yêu cầu không (không thiếu, không thừa), sau đó mới tới chất lượng (trường hợp biên, xử lý lỗi, bảo mật, test có kiểm tra thật). Kết luận: `Spec: PASS|FAIL`, `Quality: PASS|FAIL`, tối đa 5 lỗi kèm `file:dòng` và mức độ.

### Skill `go` (`/crew:go`)
1. **Chia việc**: mỗi agent một kết quả, ≤ 60 lần gọi tool; việc độc lập chạy song song (tối đa 4, mỗi agent giữ file riêng, **mỗi agent viết code có git worktree riêng**, chỉ gộp lại khi đã qua bước kiểm tra).
2. **Giao việc**: chọn agent rẻ nhất làm được (bảng trên).
3. **Bước kiểm tra**: chỉ tính xong khi `crew-run` cho thấy kiểm tra đều qua (kèm exit code), việc code có bằng chứng test đỏ rồi xanh, và với thay đổi giao diện hoặc diff rủi ro thì `crew-check` qua cả hai lớp soát. Agent tự nói "xong" không tính.
4. **Chỉ nâng model khi thất bại**: Haiku hỏng 2 lần thì chuyển Sonnet; Sonnet hỏng 2 lần thì chuyển `crew-arch`.
5. **Báo một lần** mỗi đợt, kèm lệnh, exit code và kết luận soát.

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

## Cách dùng
| Gõ | Làm gì |
|---|---|
| `/crew:go <việc cần làm>` | Chia việc lớn cho cả đội, tự chọn model rẻ nhất phù hợp, xong báo một lần |
| `/crew:watch` | Mở trang theo dõi agent |
| "dùng crew-dev …" | Viết code theo yêu cầu (Sonnet) |
| "dùng crew-run …" | Chạy test, sửa lỗi dễ, dọn file (Haiku, rẻ nhất) |
| "dùng crew-check …" | Soát ảnh/code, trả lời ngắn (Sonnet, chỉ đọc) |
| "dùng crew-art …" | Chạy quy trình hình ảnh/video (Sonnet) |
| "dùng crew-arch …" | Việc khó: thiết kế, lỗi lạ, soát cuối (Opus) |

Ví dụ: `/crew:go làm trang thanh toán theo docs/payment-plan.md, có test`

## Trang theo dõi
`/crew:watch` chạy một server Node nhỏ ở **127.0.0.1:4790** và mở trang. Trang tự cập nhật mỗi 3 giây, xem được mọi project Claude Code trên máy.

- **Đầu trang**: đèn trạng thái (xanh: ổn định, vàng: có agent dừng giữa chừng, đỏ: mất kết nối server); nút **EN / VI** (trình duyệt nhớ lựa chọn, hoặc dùng `?lang=vi`; mặc định tiếng Anh); khung giờ 3, 6 hoặc 24 giờ.
- **Cột trái**: lọc theo trạng thái (tất cả, đang chạy, đã dừng, đã xong, có cảnh báo); **danh sách crew** là các phiên Claude chính nhóm theo project, chỉ hiện phiên có gọi agent hoặc đang làm. Bấm một phiên để cả trang chỉ hiện phiên đó.
- **Giữa**: ô số liệu (tổng, đang chạy, đã dừng, đã xong, tiến độ chung, giới hạn tài khoản 5 giờ / tuần); **bản đồ điều phối** (phiên chính nối dây tới các thẻ agent, dây đang chạy có hiệu ứng chảy, thẻ ghi vai trò, model, thời gian, số bước, token đọc và thanh số bước trên ngưỡng 60); chế độ **Danh sách** chia làn đang chạy / đã dừng / xong, agent con thụt vào dưới agent cha; **hàng đợi kế hoạch** từ `plans/*/plan.md` mới nhất; danh sách **đã xong**.
- **Cột phải**: **chi tiết tác vụ** (số bước, token, ngữ cảnh, giờ bắt đầu, cảnh báo, 5 bước gần nhất, nút xem báo cáo đầy đủ); **hoạt động gần đây**.
- **Nhật ký chi tiết** (cuộn xuống): phiên chính trong 30 phút qua kèm ước tính % giới hạn; **cảnh báo lãng phí token** (quá 100K không bàn giao, quá 60 bước, 3+ kết quả lệnh dài, 2+ ảnh cỡ lớn) xếp theo token đọc lại; dòng thời gian; token viết theo model; ngữ cảnh agent đang chạy.

**Ý nghĩa các con số**
- *Thanh % trên thẻ* là số bước đã dùng trên ngưỡng 60, không phải % công việc.
- *Token đọc* là phần đọc lại ngữ cảnh, chi phí thật; *token viết* là phần agent viết ra.
- *Giới hạn tài khoản* lấy từ file cache (`ck-usage-limits-cache.json` trong thư mục tạm) do hook status line ghi. Không có file này thì trang hiện tỷ lệ dùng của từng phiên trên máy. Trang không gọi API nào.

**Tham số server**
| Tham số | Mặc định | Ý nghĩa |
|---|---|---|
| `--port` | `4790` | Cổng (luôn 127.0.0.1) |
| `--hours` | `24` | Đọc transcript trong bao nhiêu giờ |
| `--plan` | `plans/*/plan.md` mới nhất | File kế hoạch cho hàng đợi |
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
Bộ test 58 ca chạy bằng test runner có sẵn của Node, không cần cài gì:
```bash
npm test
```
Bao gồm luật cảnh báo lãng phí, đọc transcript, server chạy thật đầu-cuối (trên `HOME` giả, không đụng phiên thật), cả hai ngôn ngữ của trang, 2 script, hook, cấu trúc plugin và luật của từng vai (test trước, nguyên nhân gốc, soát hai lớp, worktree). Danh sách từng ca: [docs/test-cases.md](docs/test-cases.md). CI chạy trên Ubuntu (Node 18, 20, 22) và macOS mỗi lần push.

Giấy phép: MIT
