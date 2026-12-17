# crew: a cheap, fast multi-agent crew for Claude Code

A Claude Code plugin that lets you run many background agents **cheaply** without losing quality or speed.

**What's inside**
- **5 role agents**, each with its model and reasoning effort already set:

  | Agent | Model | Role |
  |---|---|---|
  | `crew-arch` | Opus, high effort | Design, tricky bugs, final review |
  | `crew-dev` | Sonnet | Writes code from a spec |
  | `crew-art` | Sonnet | Asset pipelines: generating images and video, cutting sprite sheets |
  | `crew-run` | Haiku | Runs tests and scripts, fixes obvious errors, cleans up |
  | `crew-check` | Sonnet, read-only | Checks images and diffs, returns a short verdict |

- **The `go` skill**: how to split work, route it to the right agent, escalate only on failure, and report once. A **verify gate** blocks "done" until `crew-run` shows passing checks (exit codes) and, for visuals or risky diffs, `crew-check` returns `PASS`.
- **A SessionStart hook** that re-injects a 4-line routing reminder on startup, `/clear` and compaction, so the crew rules survive a compacted context. Turn it off with `CREW_HOOK=off`.
- **2 token-saving scripts**:
  - `quiet-run.sh` runs a command and prints only its tail and errors;
  - `peek-image.sh` shrinks an image to a small preview before the agent looks at it.
- **A local dashboard**, started with `/crew:watch`. It covers every Claude Code project on the machine: a left nav with status filters and the crew list (sessions grouped by project), a task map (main session hub wired to its agent cards, each with a 60-step budget bar), a plan queue, a finished list, a detail panel for the selected agent, a recent-activity feed and 5-hour / weekly account usage. Below it: each agent's status, model, tokens re-read and written, how full its context is, and a timeline. A **waste card** flags agents that went past 100K context without a handoff, ran over 60 steps, pulled 3+ oversized tool results or 2+ full-size images, ranks them by tokens re-read and names the most common habit to fix in the next brief.

## Why it saves tokens
Measured on a real project (36 agents): **~99% of tokens were context re-reads** (1.09 billion re-read vs 5.4 million written). Every step re-reads the whole context, so long agents, long logs and full-size images cost the most. The plugin cuts all three:
- short agents of at most about 60 steps;
- compact command output;
- small image previews;
- a handoff at about 100K tokens of context.

On top of that, routine work runs on Sonnet or Haiku instead of Opus.

## Install
```
/plugin marketplace add kingkongqn4444/agent-crew
/plugin install crew@agent-crew
```
Then restart Claude Code (`/exit`, then `claude`) so the new commands and agents load. Check it with `claude plugin list` (shows `crew@agent-crew ✔ enabled`).

Requirements: Node 18+ for the dashboard. ImageMagick is optional; on macOS, `sips` is used as a fallback.

## Use
Ask Claude, for example:
> "Use go: split this plan into units and run them with the crew agents."

Or call an agent directly by name (`crew-dev`, `crew-run`, …). Open the dashboard with `/crew:watch`.

## Privacy
The dashboard only reads Claude Code's own local transcripts (`~/.claude/projects/...`), listens on 127.0.0.1 only and sends nothing anywhere.

License: MIT

## Hướng dẫn nhanh (tiếng Việt)
| Gõ | Làm gì |
|---|---|
| `/crew:go <việc cần làm>` | Chia việc lớn cho cả đội agent, tự chọn model rẻ nhất phù hợp, xong báo 1 lần |
| `/crew:watch` | Mở trang theo dõi agent tại http://localhost:4790, có thẻ "Cảnh báo lãng phí token" chỉ ra agent nào phí và vì sao |
| "dùng crew-dev …" | Code theo yêu cầu (Sonnet) |
| "dùng crew-run …" | Chạy test, sửa lỗi dễ, dọn file (Haiku, rẻ nhất) |
| "dùng crew-check …" | Soát ảnh/code, trả lời ngắn (Sonnet, chỉ đọc) |
| "dùng crew-art …" | Chạy quy trình hình ảnh/video (Sonnet) |
| "dùng crew-arch …" | Việc khó: thiết kế, lỗi lạ, soát cuối (Opus) |

`/crew:go` chỉ báo xong khi đã qua bước kiểm tra (test/tsc có exit code, soát ảnh/diff trả `PASS`). Plugin tự nhắc lại luật giao việc sau mỗi lần compact (tắt bằng `CREW_HOOK=off`).

Ví dụ: `/crew:go làm trang thanh toán theo docs/payment-plan.md, có test`
Cài xong phải thoát Claude Code rồi mở lại thì lệnh mới có. Kiểm tra: chạy `claude plugin list` thấy `crew@agent-crew ✔ enabled` là được.
