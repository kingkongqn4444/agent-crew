# crew: background agents that prove their work

**English** | [Tiếng Việt](README.vi.md)

[![test](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml/badge.svg)](https://github.com/kingkongqn4444/agent-crew/actions/workflows/test.yml)

You ask Claude Code for something big. Several agents run for half an hour, you can't tell what they are doing, one of them says "done", and the tests are red.

**crew** is a free Claude Code plugin that fixes this. You say what you want in plain words. crew splits it into small tasks, gives each one to the cheapest model that fits, shows every step live in your browser, and calls a task "verified" only after its checks have passed.

```
/plugin marketplace add kingkongqn4444/agent-crew
/plugin install crew@agent-crew
```

| | |
|---|---|
| ✅ **"Verified" means checked** | A script runs each task's tests and keeps the exit codes. No fresh pass, no "verified": a task closed without proof is marked as unproven. Copy and art, which no test can judge, are scored by a second agent. |
| 👀 **You can follow along** | See the plan before any agent starts, with a token estimate once crew has past runs to go on. Then watch the steps get ticked, in everyday words, with problems at the top. |
| 💸 **Expensive models only where they matter** | Haiku runs builds, Sonnet writes code, Opus designs and does the final review. You never have to pick an agent. |
| 🧠 **It learns your project** | Turn on `lessons` in setup: a failed check then has to leave a one-line lesson, or a reason why there is none. The next similar task finds the lesson in its brief. [How it works](#it-learns-from-your-project) |
| 🛡️ **Guards against accidents** | crew agents are stopped from opening `.env`, pushing, publishing or deleting outside your project. It stops mistakes, not attackers: [limits](#limits-of-the-safety-guard). |
| 🎯 **More than code** | Short playbooks for code, images, games, marketing copy and unclear requests. Only a task that matches reads one. |

No extra account and no npm packages: you need Claude Code and Node.js 18+. The dashboard runs on your machine and sends nothing anywhere.

**What `/crew:watch` looks like while a job runs:**

![Demo of /crew:watch: the plan appears as a board, cards fly through Backlog, Ready, In progress, Testing, Review and Done as agents work, then the Details page shows every action as a square (sample data)](docs/dashboard.gif)

<sub>The real page, playing a short sample job. English and Vietnamese.</sub>

## First time? 4 steps
1. **Install**: type the two commands above in Claude Code, then restart it.
2. **Set up your project**: type `/crew:setup`. It looks around, shows what it would add, and writes only after you say yes. Pick `lessons` to turn learning on.
3. **Ask for the work**: type `/crew:go` and say what you want in plain words, for example `/crew:go add a contact form, with tests`. You see the list of tasks first. A plan without warnings then starts by itself; otherwise it asks you.
4. **Watch**: type `/crew:watch`.

## What happens when a task fails
From a real trial run in a small test project:
1. An agent finished its task. The script ran the project's release check: it failed, so the task stayed open.
2. The agent fixed it, the check passed, and a lesson about the cause was saved.
3. A later task of the same kind got that lesson in its brief and passed its checks the first time.

## Is it for you?
**Yes**, if you give Claude Code jobs with several parts (a feature with tests, a batch of images, a page with its copy) and want to see what you are paying for.

**Not needed** for a quick question or a one-file fix: plain Claude Code is simpler there.

**How much will it save?** We have no before-and-after benchmark, so we won't quote a percentage. What we measured is [where the tokens go](#why-it-saves-tokens), and the dashboard shows the numbers for your own agents.

If crew helps you, a ⭐ on GitHub helps others find it. Something confusing or broken? [Open an issue](https://github.com/kingkongqn4444/agent-crew/issues).

---

## Contents
- [Why it saves tokens](#why-it-saves-tokens)
- [What's inside](#whats-inside)
- [Install](#install)
- [Guards](#guards)
- [Use](#use)
- [The dashboard](#the-dashboard)
- [Token-saving scripts](#token-saving-scripts)
- [Configuration](#configuration)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [Tests](#tests)

---

## Why it saves tokens
Measured on one developer's machine (746 agents, 30 days to 2026-12-26, each API reply counted once): **about 99% of all tokens were context re-reads**, 3.4 billion re-read against 27 million written. Every tool call re-reads the whole conversation, so the cost of an agent is roughly *steps × context size*. Long agents, long command logs and full-size images cost the most.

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
| Agent | Model | Use it for |
|---|---|---|
| `crew-arch` | Opus · high | Design, data safety, unknown bugs, final review |
| `crew-dev` | Sonnet · medium | Code from a spec, test first |
| `crew-art` | Sonnet · medium | Image/video pipelines, sprite sheets |
| `crew-run` | Haiku · low | Builds, tests, scripts, cleanup |
| `crew-check` | Sonnet · low | Read-only review: diffs, images, test output |

Each agent carries standing rules: route noisy commands through `quiet-run.sh`, images through `peek-image.sh`, grep before reading, batch commands, and hand off at about 100K context. On top of that, each role has its own discipline:
- **`crew-dev` works test first**: write a test that fails for the expected reason, make it pass with the smallest change, tidy up while green, never weaken a test to get green. The report shows the red line and the green run.
- **`crew-arch` debugs root cause first**: reproduce, check recent changes, trace the bad value back, test one hypothesis at a time, fix the cause with a failing test, and stop patching after 3 failed fixes.
- **`crew-check` reviews in two passes**: first "does it do exactly what the brief asks, nothing missing, nothing extra", then quality (edge cases, errors, security, real assertions). Verdict: `Spec: PASS|FAIL`, `Quality: PASS|FAIL`, at most 5 problems with `file:line` and severity.

### The `go` skill (`/crew:go`)
How to run a job with the crew:
1. **Split**: one deliverable per agent, ≤ 60 tool calls; independent units in parallel (max 4 at once, each owning distinct files, **each code agent in its own git worktree**, merged back only after its gate passes); one short context pack (`/crew:setup`) instead of long docs.
2. **Route**: send each unit to the cheapest agent that fits (table above).
3. **Report before launch**: the plan is written as a run sheet (`plans/<run>/plan.md` plus one short brief per unit, each with 2 to 8 steps). A preflight script checks it: missing steps, more than 60 planned calls, two parallel units owning the same file, more than 4 at once. It also estimates tokens from your own past agents, always with the sample size. Clean result: launch. Warnings: it asks you first.
4. **Verify gate**: a script, `crew-verify.mjs`, runs the check commands written in the task's brief and saves the exit codes to `verify.json`. `crew-close.mjs` refuses "completed" without a fresh pass (unless the task is openly marked unproven), also when the task's files changed after the check. Work no command can test (text, design) is scored by `crew-check` instead, at most 3 rounds. A pass only proves what the check tests.
5. **Escalate only on failure**: 2 failures on Haiku move the unit to Sonnet; 2 on Sonnet move it to `crew-arch`.
6. **Report once** per finished batch, listing commands, exit codes and verdicts, plus a few quality numbers (`crew-stats.mjs`: how many tasks passed on the first check, tokens per passed task).

Five short **playbooks** (brief, code, image, game, marketing) are read only by a task that matches.

### Project setup (`/crew:setup`)
A script detects your stack, package manager, test/build/lint/typecheck commands and top-level folders. It reads a fixed list of manifest files, never `.env` or script bodies, and the detection uses no model tokens.

**It asks before writing** (changed from 1.4, which wrote right away). First you get a preview, then you choose all, some or nothing:

| Item | File | What it is |
|---|---|---|
| `context` | `.claude/crew-context.md` | Facts the agents read, so they don't rediscover the project |
| `claude-md` | `CLAUDE.md` | A starter file, only if you have none |
| `lessons` | `.claude/crew-lessons.md` | Turns learning on (next section) |

A file you already have is left as it is; the one exception is a context file setup made and you never edited, which it can refresh. What crew learns is kept in two files on your machine, added to git's local exclude file (`.git/info/exclude`), not to `.gitignore`.

### It learns from your project
Choose `lessons` in `/crew:setup` and crew gets to know this project as you use it:
1. **It remembers results.** Each finished task is saved by a script: which agent, what kind of work, passed at once or after a retry, which check failed.
2. **It writes a lesson after a failure.** A task that failed a check or got stuck cannot be closed without one line on what went wrong and what to do next time (or a reason why there is nothing to learn).
3. **It hands lessons to the right task.** The next plan check puts at most 5 matching lessons into each brief, so image lessons go to image tasks. Those lines sit in the task files under `plans/` while a task is open and are removed when it is completed; mind this if you commit `plans/`.
4. **It suggests changes, you decide.** After 5 tasks of one kind by the same agent it may suggest another agent, a project rule for a check that keeps failing, or merging old lessons. Run `/crew:setup` again to see them. Nothing changes without your yes.

What it does not do: change its own skills or guards, share anything between projects, or learn from text it reads on web pages or in files. It learns only from recorded results and your corrections, so a new project starts with nothing. The lessons are written by the model; read them now and then.

To see or edit them, open `.claude/crew-lessons.md` (at most 40 lines). To stop learning, delete that file; delete `.claude/crew-history.jsonl` to forget the results too.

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
- Node.js 18+ for the scripts, the guards and the dashboard.
- Optional: ImageMagick (`magick`) for `peek-image.sh`. On macOS, `sips` is used when ImageMagick is missing (no cropping).

## Guards
Two hooks are on as soon as the plugin is installed. To turn one off, set the variable before starting Claude Code, for example `CREW_SAFETY_GUARD=off claude`.

| Guard | What it stops | Off switch |
|---|---|---|
| Launch guard | Starting a planned task (a prompt beginning `Run: … plan.md U<n>`) when the plan was never checked, failed its check, or changed since. The message gives the command that fixes it. | `CREW_LAUNCH_GUARD=off` |
| Safety guard | **Crew agents only**: reading secret files (`.env`, keys), pushing or publishing, recursive deletes outside the project, git commands that throw away work, `DROP`/`TRUNCATE`, and writing their own proof of a pass | `CREW_SAFETY_GUARD=off` |

Your own session is never stopped by the safety guard: when you ask for a push or a deploy, the main session does it.

### Limits of the safety guard
It stops **mistakes, not attackers**. It reads the command text, so it does not see:
- a script that reads `.env` itself;
- what a script or `make` target does inside (names like `deploy.sh` or `make deploy` are blocked by name only);
- commands sent over `ssh` or `docker exec`;
- SQL inside a `.sql` file;
- deletions by `rsync --delete`;
- tools other than Bash, Read, Edit, Write and Grep (for example MCP tools).

Files inside temporary folders (outside your project) are not treated as secrets. **Without Node there is no guard at all.** For real isolation use Claude Code's sandbox and permission rules. An optional extra for `.claude/settings.json` (it applies to your own session too, and does not stop a script from reading the file):

```json
{
  "permissions": {
    "deny": ["Read(./.env)", "Read(./.env.*)", "Read(./**/*.pem)", "Read(./**/*.key)"]
  }
}
```

## Use
Once per project, let the crew learn the stack:
```
/crew:setup
```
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

When something is stuck, a **Needs you** column appears first on the board, with the reason on the card:

![Simple view: a board with Needs you, Backlog, Ready, In progress, Testing, Review and Done columns, one card per task (sample data)](docs/dashboard-simple.png)

**Two views** (switch in the header, remembered in the browser; `?view=simple` or `?view=full` also works)
- **Simple** (default): a board. A sentence and a progress bar say where the job stands, then one card per task, plus a **Needs you** column only when something is stuck. Click a card for its steps, *See what the agent did* (the log) and *See the review*.
  - The columns follow the work, and a card moves only on evidence:

    | Column | A card is here when |
    |---|---|
    | **Backlog** | it waits for another task |
    | **Ready** | nothing is in its way |
    | **In progress** | an agent works on it |
    | **Testing** | the agent says it is done; `crew-verify` is due, running or failed (the card names the failed command) |
    | **Review** | the checks passed; `crew-check` reviews it, or it waits to be closed. Copy and art are judged here instead of tested |
    | **Done** | it is closed: *checked* with recorded proof, *not checked* without |
  - Tabs: **This plan** or **All plans**. With all plans, a column shows 8 cards until you press *show more*.
  - A card flies to its new column when its state changes. Motion is off when your system asks to reduce motion.
- **Details**: live numbers, every action and every agent, for tokens, timelines and several sessions at once.

**Header**
- Health light (on Details): green "All systems normal", red when an agent stopped midway. In both views it turns red when the server is unreachable.
- **EN / VI** language switch (remembered in the browser; `?lang=en` or `?lang=vi` also works). English is the default.
- Time window (on Details): 3, 6 or 24 hours.

![Details view: number cards, one square per agent action, bars over time and a table of agents (sample data)](docs/dashboard-details.png)

<details>
<summary><b>Everything on the Details page</b></summary>

**Live part (top)**
- Three number cards: agents at work, actions in the time window, actions per minute. Below them, tokens re-read and account limits (5-hour and weekly).
- **Latest actions**: one square per thing an agent did (running, done, failed or unknown), up to the newest 1200; fewer when the window is narrow. Hover for details, click for the agent's log.
- **Actions over time**: bars across the time window.
- **Search** and status filters (All, Running, Quiet, Finished, Stopped, With warnings) over a **table** of agents: start time, task, model, tool calls, tokens re-read, duration, status and log. The filter also applies to the task map.

**Below it, left column**
- **Crews**: main Claude sessions grouped by project. Only sessions that called agents, or that are working right now, are listed. Click one to scope the Details page to it.

**Middle**
- **Run report**: the plan, visible *before* any agent starts. Every unit shows its agent, files, estimate and steps, and the steps are ticked while the agent works. A line under each running unit says what is happening now. Pick another run in the menu.
- **Task map**: the focused session as a hub, wired to its agent cards (running first). Running wires animate, stopped ones are red. Each card shows the role, model, elapsed time, tool calls, tokens read and a bar of tool calls used out of the 60-call budget. Switch to **List** to see every agent grouped into running / quiet / stopped / finished lanes, with sub-agents nested under their parent.

**Right column**
- **Task detail** for the selected agent (or the first running one): tool calls, tokens read and written, context fill, start time, warnings and the last 5 actions.
- **Agent log** (drawer): what the agent did in plain words, grouped under the steps of its brief, with failures listed first. Tabs show the brief, the final report and the raw data.
- **Recent activity**: starts, finishes and stops.

**Bottom of the page**
- Main Claude sessions active in the last 30 minutes, with an estimate of each session's share of the 5-hour and weekly limits.
- **Technical numbers** (folded):
  - **Token waste warnings**: agents that went past 100K context without a handoff, ran over 60 steps, pulled 3+ oversized tool results or 2+ full-size images, ranked by tokens re-read, plus the most common habit to fix in the next brief.
  - Agent timeline, tokens written per model, context of running agents.

</details>

**What the numbers mean**
- *Step states* come from the agent and the verify gate, never from guesswork:

  | State | Meaning |
  |---|---|
  | not started | Nothing reported yet |
  | doing | The step the agent says it is on |
  | agent says done | The agent moved past it or reported it. Not checked yet |
  | verified | The unit passed the verify gate and the evidence is recorded |
  | failed / stuck | The agent reported a failure, or the unit is blocked |

  Crew agents report by starting each command description with `[3/5]`, text they write anyway, so it costs almost nothing. Agents that don't do this get a plain activity view with no invented progress.
- *Quiet* means no output for 10 minutes. The agent may be running a long command or may be dead; the page shows what it is waiting for. *Stopped* appears only when Claude Code reports the agent killed or failed.
- *Result unknown* on a test means the exit code was hidden, for example by `npm test | tail`.
- *Progress bars on task map cards* show tool calls used of the 60-call budget, not "work done".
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
| `--plan` | the running plan, else the newest `plans/*/plan.md` | Plan file for the run report |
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
| `CREW_LAUNCH_GUARD=off` | Disable the [launch guard](#guards) |
| `CREW_SAFETY_GUARD=off` | Disable the [safety guard](#guards) |
| `AGENT_CREW_TMP` | Folder for `quiet-run.sh` logs and `peek-image.sh` previews |
| `AGENT_CREW_PROJECT` | Project folder the dashboard treats as "this project" (run report, `--only-this-project`) |

## Privacy
The dashboard only reads Claude Code's own local transcripts (`~/.claude/projects/...`) and the local usage cache. It listens on 127.0.0.1 only, sends nothing anywhere and cannot change anything.

## Troubleshooting
- **`/crew:watch` or the agents are missing after install**: restart Claude Code, then check `claude plugin list`.
- **Port 4790 already in use**: a dashboard is probably already running; open http://localhost:4790, or start another one with `--port 4791`.
- **A project is missing from the crew list**: only sessions that called agents or are working right now are listed, inside the chosen time window. Try the 24-hour window.
- **Account limits show "?"**: no usage cache was found. The per-session share of local usage is shown instead.

## Tests
The plugin ships a test suite (294 cases) on Node's built-in runner, with no dependencies:
```bash
npm test
```
It covers waste-warning rules, transcript parsing, the dashboard server end to end (on a fake `HOME`, never your real sessions), both dashboard languages, the scripts, both guards, the verify gate, setup, the playbooks, the hooks, the plugin packaging and the role rules (test first, root cause, two-pass review, worktrees). Every case is listed in [docs/test-cases.md](docs/test-cases.md). CI runs it on Ubuntu (Node 18, 20, 22) and macOS on every push.

License: MIT

