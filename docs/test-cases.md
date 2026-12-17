# Test cases

The plugin has no npm dependencies; the suite uses Node's built-in test runner (`node:test`, Node 18+).

```bash
npm test            # or: node --test tests/*.test.mjs
```

Every test builds its own throwaway `HOME` with fake Claude Code transcripts, so it never reads your real sessions. CI runs the suite on Ubuntu (Node 18, 20, 22) and macOS (Node 22) on every push and pull request ([workflow](../.github/workflows/test.yml)).

## Waste warnings — `tests/waste-warnings.test.mjs`
| # | Case | Expected |
|---|---|---|
| W1 | Limits | Handoff at 100K context, at most 60 steps |
| W2 | Clean agent | No warnings |
| W3 | Context 118K, no handoff | `ctx` warning with `n: 118` |
| W4 | Context over 100K, final text says "Handoff" or "Bàn giao" | No warning |
| W5 | Exactly 60 steps / 75 steps | None / `steps` warning with `n: 75, max: 60` |
| W6 | Oversized tool results (string and text parts) | Counted; worst tool and length remembered |
| W7 | 2 vs 3 oversized results | Habit starts at 3 (`output` warning with count, size in K, tool) |
| W8 | Full-size images inside results and as loose parts; small previews | Only full-size ones counted; `image` warning |
| W9 | Every rule at once | Order `ctx, steps, output, image`; each has ASCII English fallback text |

## Transcript readers — `tests/transcript-readers.test.mjs`
| # | Case | Expected |
|---|---|---|
| T1 | `projectDirFor('/work/shop-web')` | `~/.claude/projects/-work-shop-web` |
| T2 | Agents in a 24h window | Old agents skipped, newest first |
| T3 | Agent status | `finished` on `end_turn`, `stopped` when cut off, `running` when written in the last 90 s |
| T4 | Agent summary | Description, role, session, model, step count, steps newest first (tool description preferred), tokens re-read / written, context, final report |
| T5 | Agent that spawns another | Parent lists the child's `toolUseId` |
| T6 | Agent past 100K context | Carries a `ctx` warning; clean agent carries none |
| T7 | Half-written last line | Line skipped, rest of the transcript still counts |
| T7b | Transcript with no readable row | Skipped, not shown as an empty agent |
| T8 | 12-minute window | Only agents touched in it |
| T9 | Missing project folder | Empty list, no error |
| T10 | Main session | Title, last prompt, cwd, model, context |
| T11 | Session status | `waiting` after `end_turn`, `idle` when quiet mid-turn, `running` when just written |
| T12 | Session window | 5-hour-old session hidden at 30 min, shown at 6 h |
| T13 | `plan.md` phase table | Reads number / name / status; ignores bad statuses; missing file or `null` gives `[]` |

## Dashboard server — `tests/dashboard-server.test.mjs`
Runs the real server on a free port against a fake `HOME` with two projects.

| # | Case | Expected |
|---|---|---|
| S1 | `GET /api/state` | Sessions and agents of both projects, tagged with the project name; current project marked `home` |
| S2 | Plan queue | Newest `plans/*/plan.md` of the current project and its phases |
| S3 | `--only-this-project` | Only the current project |
| S4 | `--hours 0.1` | Window narrowed to 6 minutes |
| S5 | Page assets | Every `<script>` / `<link>` in the page is served with the right content type and the exact file bytes |
| S6 | Unknown paths, server source, `..` traversal | Fall back to the page; nothing outside the whitelist is served |
| S7 | Bind address | Listens on 127.0.0.1 only |

## Dashboard language — `tests/dashboard-i18n.test.mjs`
Runs `monitor-i18n.js` in a VM with a small fake browser.

| # | Case | Expected |
|---|---|---|
| L1 | Key sets | English and Vietnamese define exactly the same keys (100+) |
| L2 | Every entry | Renders a non-empty string in both languages (no `undefined` / `NaN`) |
| L3 | Vietnamese browser, nothing saved | English |
| L4 | Priority | `?lang=` beats the saved choice, which beats the default; unknown codes ignored |
| L5 | `setLang` | Switches, saves to `localStorage`, ignores unknown codes |
| L6 | Formatting | `1 step` / `34 steps`, `5 min`, `1h05`; Vietnamese `34 bước`, `1g05` |
| L7 | Missing key | Falls back to English, then to the key |
| L8 | Waste warning text | Worded from the numbers in the current language; old server text used as fallback |
| L9 | Client scripts and page | No hard-coded Vietnamese outside the dictionary |

## Scripts and hook — `tests/scripts-and-hooks.test.mjs`
| # | Case | Expected |
|---|---|---|
| H1 | `quiet-run.sh -n 3` on 200 lines | Prints the last 3 lines, `[exit 0]`, the log path and line count; the log has all 200 lines under `AGENT_CREW_TMP` |
| H2 | Failing command | Exit code passed through (`7`) |
| H3 | `-g ERROR` | Matching lines from the whole log, then the tail |
| H4 | `peek-image.sh` on a 1600×900 PNG, max 400 | JPEG preview whose longest side is 400 px, smaller than the source (skipped without ImageMagick or `sips`) |
| H5 | Crop `200x100+10+10` | 200×100 preview (skipped without ImageMagick) |
| H6 | SessionStart hook | Prints the short routing reminder |
| H7 | `CREW_HOOK=off` | Prints nothing |

## Packaging — `tests/plugin-manifest.test.mjs`
| # | Case | Expected |
|---|---|---|
| P1 | `plugin.json`, `marketplace.json` | Valid JSON, same plugin name, semver version |
| P2 | `package.json` | Same version as `plugin.json` |
| P3 | Agents | Exactly the 5 role agents, each with the documented model and effort and a description |
| P4 | `crew-check` | Read-only: no Write or Edit tools |
| P5 | Agent rules | Every agent mentions `quiet-run.sh`; writers hand off at ~100K |
| P6 | Skill and command | `go` skill and `watch` command have descriptions; `watch` starts the bundled server |
| P7 | `hooks.json` | Valid, and every script it calls exists and is a bash script |
| P8 | Scripts | `quiet-run.sh`, `peek-image.sh`, `session-start.sh` are executable |
| P9 | `crew-dev` | Test first: fails for the expected reason, then passes; never weakens a test |
| P10 | `crew-arch` | Root cause before any fix: reproduce first, stop after 3 failed fixes |
| P11 | `crew-check` | Two passes (spec, then quality) with the `Spec:` / `Quality:` verdict format |
| P12 | `go` skill | Parallel code agents in their own git worktrees (add, merge after gate, remove); verify gate asks for test-first evidence |
| P13 | All agents | Waits and polls have a timeout; agents stop their background shells before reporting |
