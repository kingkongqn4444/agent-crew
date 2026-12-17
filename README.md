# crew: a cheap, fast multi-agent crew for Claude Code

A Claude Code plugin for running many background agents **cheaply**, without losing quality or speed. It ships five role agents with their model and effort already set, an orchestration skill with a verify gate, two token-saving scripts, a reminder hook that survives compaction, and a live local dashboard in English and Vietnamese.

![Agent dashboard (English, sample data)](docs/dashboard-en.png)

<sub>Screenshot taken with sample data. The dashboard also speaks Vietnamese: click **VI** in the header ([screenshot](docs/dashboard-vi.png)).</sub>

---

## Contents
- [Why it saves tokens](#why-it-saves-tokens)
- [What's inside](#whats-inside)
- [Install](#install)
- [Use](#use)
- [The dashboard](#the-dashboard)
- [Token-saving scripts](#token-saving-scripts)
- [Configuration](#configuration)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [Hướng dẫn nhanh (tiếng Việt)](#hướng-dẫn-nhanh-tiếng-việt)

---

## Why it saves tokens
Measured on a real project (36 agents): **about 99% of all tokens were context re-reads**, 1.09 billion re-read against 5.4 million written. Every tool call re-reads the whole conversation, so the cost of an agent is roughly *steps × context size*. Long agents, long command logs and full-size images cost the most.

The crew cuts all of them:

| Lever | How |
|---|---|
| Fewer steps per agent | One agent = one deliverable in **≤ 60 tool calls**; loops go into scripts |
| Small tool results | `quiet-run.sh` keeps only the tail, matching lines and the exit code |
| Few, small images | `peek-image.sh` makes a ~768 px JPEG preview before an agent looks |
| Short-lived agents | Hand off to a fresh agent at about **100K tokens** of context |
| Cheap models for routine work | Sonnet or Haiku instead of Opus, with Opus kept for design and review |

## What's inside

### 5 role agents
| Agent | Model / effort | Tools | Use it for |
|---|---|---|---|
| `crew-arch` | Opus / high | read + write | System design, data safety, tricky math, first-of-a-kind pipelines, unknown bugs, final review |
| `crew-dev` | Sonnet / medium | read + write | Code from a written spec or plan: features, UI, APIs, tests |
| `crew-art` | Sonnet / medium | read + write | Asset pipelines: image/video generation, cutting sprite sheets, conversions, contact sheets |
| `crew-run` | Haiku / low | read + write | Builds and tests, obvious fixes, running scripts, cleanup, regenerating files |
| `crew-check` | Sonnet / low | **read-only** | Looks at images, diffs or test output and returns a short `PASS` / `FAIL` verdict |

Each agent carries standing rules: route noisy commands through `quiet-run.sh`, images through `peek-image.sh`, grep before reading, batch commands, and hand off at about 100K context.

### The `go` skill (`/crew:go`)
How to run a job with the crew:
1. **Split**: one deliverable per agent, ≤ 60 tool calls; independent units in parallel (max 4 at once, each owning distinct files); a short context pack instead of long docs.
2. **Route**: send each unit to the cheapest agent that fits (table above).
3. **Verify gate**: a unit is done only when `crew-run` shows the project's checks passing (with exit codes) and, for visual or risky changes, `crew-check` returns `PASS`. The agent's own "done" does not count.
4. **Escalate only on failure**: 2 failures on Haiku move the unit to Sonnet; 2 on Sonnet move it to `crew-arch`.
5. **Report once** per finished batch, listing commands, exit codes and verdicts.

### SessionStart hook
Prints a 4-line routing reminder on startup, `/clear` and compaction, so the crew rules survive a compacted context. Turn it off with `CREW_HOOK=off`.

### Local dashboard (`/crew:watch`)
A read-only page at http://localhost:4790 that shows every agent on the machine live. See [The dashboard](#the-dashboard).

## Install
```
/plugin marketplace add kingkongqn4444/agent-crew
/plugin install crew@agent-crew
```
Then restart Claude Code (`/exit`, then `claude`) so the new commands and agents load. Check it with `claude plugin list`: it should show `crew@agent-crew ✔ enabled`.

**Update** to the latest version:
```
claude plugin marketplace update agent-crew
claude plugin update crew@agent-crew
```
Then restart Claude Code.

**Requirements**
- Claude Code with plugin support.
- Node.js 18+ for the dashboard.
- Optional: ImageMagick (`magick`) for `peek-image.sh`. On macOS, `sips` is used when ImageMagick is missing (no cropping).

## Use
Hand a whole job to the crew:
```
/crew:go build the checkout page from docs/payment-plan.md, with tests
```
Or ask in plain words, for example *"Use go: split this plan into units and run them with the crew agents."*

Call a single agent by name when the job is small:
- *"use crew-run to run the tests and fix obvious errors"*
- *"use crew-check to review this diff"*
- *"use crew-dev to implement phase 2 of plans/…/plan.md"*

Open the dashboard:
```
/crew:watch
```

## The dashboard
`/crew:watch` starts a small Node server bound to **127.0.0.1:4790** and opens it. It refreshes every 3 seconds and covers every Claude Code project on the machine.

**Header**
- Health light: green "All systems normal", amber when an agent stopped midway, red when the server is unreachable.
- **EN / VI** language switch (remembered in the browser; `?lang=en` or `?lang=vi` also works). The default follows the browser language.
- Time window: 3, 6 or 24 hours.

**Left column**
- Status filters: All, Running, Stopped, Finished, With warnings, each with a count.
- **Crews**: main Claude sessions grouped by project. Only sessions that called agents, or that are working right now, are listed. Click one to scope the whole page to it.

**Middle**
- **Tiles**: total, running, stopped and finished agents; overall progress with tokens read; account limits (5-hour and weekly).
- **Task map**: the focused session as a hub, wired to its agent cards (running first). Running wires animate, stopped ones are amber. Each card shows the role, model, elapsed time, steps, tokens read and a bar of steps used out of the 60-step budget. Switch to **List** to see every agent grouped into running / stopped / finished lanes, with sub-agents nested under their parent.
- **Plan queue**: unfinished phases from the newest `plans/*/plan.md` of the project the server was started in (in progress, blocked, pending).
- **Finished**: the latest finished agents.

**Right column**
- **Task detail** for the selected agent (or the first running one): steps, tokens read and written, context fill, start time, warnings, last 5 steps and a button for the full report (final message plus last 25 steps).
- **Recent activity**: starts, finishes and stops.

**Detailed log** (below the fold)
- Main Claude sessions active in the last 30 minutes, with an estimate of each session's share of the 5-hour and weekly limits.
- **Token waste warnings**: agents that went past 100K context without a handoff, ran over 60 steps, pulled 3+ oversized tool results or 2+ full-size images, ranked by tokens re-read, plus the most common habit to fix in the next brief.
- Agent timeline, tokens written per model, context of running agents and a per-agent list.

**What the numbers mean**
- *Progress bars on cards* show steps used of the 60-step budget, not "work done". Nothing in a transcript measures real progress.
- *Tokens read* are context re-reads, the real cost driver; *written* are output tokens.
- *Account limits* come from a usage cache file (`ck-usage-limits-cache.json` in the system temp folder) that a status-line hook writes. Without it, the page shows each session's share of local usage instead. The dashboard never calls any API.

**Server flags** (pass them to the command in `commands/watch.md` or run the server yourself):
```
node monitor/agent-monitor-server.mjs [--port 4790] [--hours 24] [--plan plans/<dir>/plan.md] [--only-this-project]
```
| Flag | Default | Meaning |
|---|---|---|
| `--port` | `4790` | Port to listen on (always 127.0.0.1) |
| `--hours` | `24` | How far back the server reads transcripts |
| `--plan` | newest `plans/*/plan.md` | Plan file for the queue |
| `--only-this-project` | off | Read only the current project instead of every project |

## Token-saving scripts
Both live in `scripts/` and are referenced by the agents as `${CLAUDE_PLUGIN_ROOT}/scripts/…`.

```bash
# Full output goes to a log file; prints the tail, lines matching -g, and the exit code.
quiet-run.sh [-n LINES] [-g REGEX] -- npm test

# Prints the path of a small JPEG preview (default 768 px), optionally cropped.
peek-image.sh path/to/image.png [maxPx] [WxH+X+Y]
```
Logs and previews go to `$AGENT_CREW_TMP` (default `$TMPDIR/agent-crew`).

## Configuration
| Variable | Effect |
|---|---|
| `CREW_HOOK=off` | Disable the SessionStart reminder |
| `AGENT_CREW_TMP` | Folder for `quiet-run.sh` logs and `peek-image.sh` previews |
| `AGENT_CREW_PROJECT` | Project folder the dashboard treats as "this project" (plan queue, `--only-this-project`) |

## Privacy
The dashboard only reads Claude Code's own local transcripts (`~/.claude/projects/...`) and the local usage cache. It listens on 127.0.0.1 only, sends nothing anywhere and cannot change anything.

## Troubleshooting
- **`/crew:watch` or the agents are missing after install**: restart Claude Code, then check `claude plugin list`.
- **Port 4790 already in use**: a dashboard is probably already running; open http://localhost:4790, or start another one with `--port 4791`.
- **A project is missing from the crew list**: only sessions that called agents or are working right now are listed, inside the chosen time window. Try the 24-hour window.
- **Account limits show "?"**: no usage cache was found. The per-session share of local usage is shown instead.

License: MIT

---

## Hướng dẫn nhanh (tiếng Việt)
| Gõ | Làm gì |
|---|---|
| `/crew:go <việc cần làm>` | Chia việc lớn cho cả đội agent, tự chọn model rẻ nhất phù hợp, xong báo 1 lần |
| `/crew:watch` | Mở trang theo dõi agent tại http://localhost:4790 (bấm **VI** trên đầu trang để xem tiếng Việt) |
| "dùng crew-dev …" | Code theo yêu cầu (Sonnet) |
| "dùng crew-run …" | Chạy test, sửa lỗi dễ, dọn file (Haiku, rẻ nhất) |
| "dùng crew-check …" | Soát ảnh/code, trả lời ngắn (Sonnet, chỉ đọc) |
| "dùng crew-art …" | Chạy quy trình hình ảnh/video (Sonnet) |
| "dùng crew-arch …" | Việc khó: thiết kế, lỗi lạ, soát cuối (Opus) |

`/crew:go` chỉ báo xong khi đã qua bước kiểm tra (test/tsc có exit code, soát ảnh/diff trả `PASS`). Plugin tự nhắc lại luật giao việc sau mỗi lần compact (tắt bằng `CREW_HOOK=off`).

Ví dụ: `/crew:go làm trang thanh toán theo docs/payment-plan.md, có test`

Cài xong phải thoát Claude Code rồi mở lại thì lệnh mới có. Kiểm tra: chạy `claude plugin list` thấy `crew@agent-crew ✔ enabled` là được.

![Trang theo dõi agent (tiếng Việt, dữ liệu mẫu)](docs/dashboard-vi.png)
