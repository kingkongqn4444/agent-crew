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
| T3 | Agent status | `finished` on `end_turn`, `quiet` when cut off and silent for 10 min, `running` when written in the last 10 min |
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
| S8 | Run sheets in `/api/state` | Units and steps listed; no briefs, reports or actions |
| S9 | `GET /api/agent` | One scanned agent; 404 for any other id |
| S10 | Foreign `Host`, non-GET | 403, 405 |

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
| P14 | Progress rule | Identical in all 5 agents and in the form the dashboard parses |
| P15 | `go` skill | Run sheet, preflight before launch, gate recorded with `crew-close`; at most 77 lines |

## Transcript parser, progress and status — `tests/transcript-parse.test.mjs`, `tests/transcript-progress.test.mjs`, `tests/transcript-outcome.test.mjs`, `tests/transcript-status.test.mjs`
| # | Case and expected result |
|---|---|
| T14 | usage counts once per message.id even when one message spans 3 rows |
| T15 | rows without message.id fall back to uuid, then to the row itself |
| T16 | finished: end_turn, handback, or meta.finished; a later user message reopens |
| T17 | pendingTool is the tool_use without a result, gone once a new message arrives |
| T18 | STEP marks come from assistant text and handback only, at a line start |
| T19 | the same mark repeated in the final report counts once |
| T20 | a mark closes the group: tools in the same message belong to the next step |
| T21 | actions: kind and target |
| T22 | actions: ok, exit code and times; unknown is never passed |
| T23 | a test run whose exit code is hidden by a pipe or a later command has no known result |
| T24 | brief, report and run link |
| T25 | tags: valid ones parse and are stripped, impossible ones are ignored |
| T26 | marks: lists, ranges and markdown bullets |
| T27 | no signal means no progress, not 0% |
| T28 | a tag finishes earlier steps and moves "doing" |
| T29 | going back to a step reopens it; a failed step stays failed |
| T30 | after a mark the next open step is doing |
| T31 | a finished agent keeps unreported steps unticked |
| T32 | actions carry their step (untagged tools inherit it) and a readable label |
| T33 | several exit lines: any non-zero fails with the first such code |
| T34 | a test runner named inside quotes is not a test run |
| T35 | a background test run has no result yet |
| T36 | a wrapped run keeps its exit line; an unwrapped test next to one stays unknown |
| T37 | only the head of a long command is tested, but a pipe after it still hides the exit |
| T38 | odd shapes do not throw |
| T39 | a file that cannot be parsed is read once until it changes |
| T40 | a resume clears the old handback: report is the newest final text |
| T41 | a call abandoned before a resume is marked and never shown as running |
| T42 | a first STEP line covering several steps does not put earlier work in step 1 |
| T43 | a non-test command that fails after a wrapped success is a failure |
| T44 | STEP lines are found quickly in long whitespace |
| T45 | silent 20 minutes with a pending Bash is quiet, not stopped |
| T46 | time is derived on every call, not frozen in the cache |
| T47 | stopped only when the parent transcript reports killed or failed, and nothing newer happened |
| T48 | a resumed agent is running again even though meta says finished |
| T49 | finished agents have no quietMs or pendingTool; deleting meta.json keeps it finished |
| T50 | heavy fields come only from agentDetail, and only for scanned ids |
| T51 | main sessions use the same 10 minute threshold |

## Run sheet, preflight and close — `tests/run-sheet.test.mjs`, `tests/run-sheet-metadata.test.mjs`, `tests/crew-preflight.test.mjs`
| # | Case and expected result |
|---|---|
| R1 | reads units with agent, owns, depends, calls, steps and gate |
| R2 | loads an old plan (Effort and Link columns), CRLF, with the agent taken from Owner |
| R3 | malformed sheets load without throwing; a link outside the run folder is not read |
| R4 | a clean sheet has no errors or warnings |
| R5 | file, step, status, dependency and cycle errors |
| R6 | step count outside 2..8 warns |
| R7 | calls: > 60 is an error, missing is a warning |
| R8 | parallel units owning the same path or a parent are errors naming both units and the path |
| R9 | globs that share a prefix but may not collide are a warning |
| R10 | more than 4 units in one wave is an error |
| R11 | code units need Owns; crew-check is exempt; unknown agents warn |
| R12 | a Gate or Blocked line outside the metadata block is not evidence |
| R13 | the phase table needs # and Status; an escaped pipe stays inside its cell |
| R14 | close keeps an escaped pipe and changes only the status cell |
| R15 | close refuses an unknown status cell and writes nothing; an empty one is filled |
| R16 | close uses the unfenced Status line, its own block only, and the leading checkbox |
| R17 | without a Status line, it goes after the heading, never above the frontmatter |
| R18 | clean sheet: exit 0, short report, "no data", preflight.json carries the sheet key |
| R19 | overlapping parallel units: exit 1, names both units and the path |
| R20 | estimate is a median with n and scope: this project from 5 agents, else all projects |
| R21 | a plan outside the project is rejected and nothing is written |
| R22 | close changes only the row status, status line, gate line and named steps |
| R23 | blocked records the reason; a later pass replaces it with the gate and --steps all |
| R24 | close refuses completed without --gate, unknown units and unknown steps, writing nothing |
| R25 | sheet key: closing a unit keeps it, changing the plan does not |

## Run report and agent log — `tests/run-report.test.mjs`, `tests/run-report-findings.test.mjs`
| # | Case and expected result |
|---|---|
| V1 | before launch every unit and step is listed and unticked |
| V2 | agent marks tick "says done", doing and failed, with the note; agent says done is not verified |
| V3 | completed + Gate verifies only marked or ticked steps |
| V4 | completed without Gate is not proof |
| V5 | a finished agent with unmarked steps is reported, never ticked |
| V6 | a blocked unit shows the reason and fails its first unfinished step |
| V7 | no marks: activity view, nothing ticked |
| V8 | a step count that differs from the sheet gives a notice and no ticks |
| V9 | a stopped agent has no step in progress; quiet keeps it |
| V10 | the latest attempt drives the ticks; older ones stay in history; other runs do not join |
| V11 | preflight is out of date by sheetKey, not by time |
| V12 | findRuns searches every root; default is the newest plan with a running agent, --plan wins |
| V13 | log: reads fold into one line, repeats by target, failures and unknown results stay apart |
| V14 | log: an unknown result never reads as passed |
| V15 | the plan named by an agent is listed even when no root leads to it |
| V16 | a run with a running or quiet agent survives the newest-8 cut |
| V17 | a ticked step is done without a mark; the blocked step is the first neither done nor ticked |
| V18 | session status follows the clock even when the file is unchanged |
| V19 | kill notices come from the notification header, not from quoted report text |
| V20 | a note shared by consecutive steps is shown once, under the last of them |

## Project setup — `tests/crew-setup.test.mjs`
| # | Case and expected result |
|---|---|
| C1 | Node: packageManager field wins; without it or a lockfile the manager is not detected |
| C2 | Python: pytest only when pyproject names it; manager from the lockfile |
| C3 | Rust, Go, Flutter and Dart get their default test command |
| C4 | mixed project: every stack, Makefile targets, and monorepo workspaces with a note |
| C5 | empty project: everything is "not detected" and the pack still has a rules section |
| C6 | folders: one level, no dot folders, node_modules or build output; a huge project stays within 60 lines |
| C7 | hash rule: first run writes a hashed pack, an unchanged rerun leaves it identical |
| C8 | hash rule: an unedited pack follows the project |
| C9 | hash rule: an edited pack, or one with no hash line, stays byte-identical and the fresh detection is printed |
| C10 | secrets: .env and tokens inside script bodies, Makefile recipes or values never reach the output |
| C11 | symlinks that leave the project are neither read nor written through |
| C12 | a missing project folder exits 1 with a message |
| C13 | the setup command runs the script, shows its output and is at most 8 lines |

## Simple view — `tests/simple-view.test.mjs`
| # | Case and expected result |
|---|---|
| M1 | simple is the default; ?view= beats the saved choice; unknown values are ignored |
| M2 | only a recorded gate counts as checked |
| M3 | headline: problems first, then work, and never "all done" without proof |
| M4 | plan text is escaped |
