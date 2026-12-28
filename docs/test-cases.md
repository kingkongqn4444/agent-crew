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
| S11 | `activity` in `/api/state` | One cell per action, without targets |
| S12 | Page structure | Ops section above the shell, without the parts it replaces |
| S13 | Shared styles | Every colour comes from the variables; no gradients or glows |
| S14 | Page scripts on a real state | Draw the Details view without errors |

## Dashboard activity — `tests/dashboard-activity.test.mjs`
The `activity` data behind the ops page, built from parsed actions without files.

| # | Case | Expected |
|---|---|---|
| A1 | Cell order and content | Oldest first across agents, each pointing into `agents`; no targets or labels |
| A2 | More than 1200 actions | Only the newest 1200 become cells; buckets count all of them |
| A3 | State codes | 0 running, 1 ok, 2 failed, 3 unknown |
| A4 | Actions outside the `--hours` window or without a valid start | Skipped |
| A5 | Buckets | Counted per session in 2-minute steps |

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
| L10 | Token counts | Whole numbers, K or M |
| L11 | Board and ops page texts | They exist; the ones the ops page replaced are gone |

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
| H8 | Every `.mjs` in `scripts/`, `hooks/`, `monitor/` | Parses (`node --check`) |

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
| P16 | Guard wiring | `hooks.json` sends Agent to the launch guard and Bash, Read, Edit, Write, Grep to the safety guard |
| P17 | Test list | Every test file is named in this document |
| P18 | Both READMEs | Open with the 4 first steps; name both off switches, the known gaps, the `deny` snippet and the credits |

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
| R12 | a wrong Kind value is a warning that lists the kinds; none, or a valid one, is not |
| R13 | a Gate or Blocked line outside the metadata block is not evidence |
| R14 | the phase table needs # and Status; an escaped pipe stays inside its cell |
| R15 | close keeps an escaped pipe and changes only the status cell |
| R16 | close refuses an unknown status cell and writes nothing; an empty one is filled |
| R17 | close uses the unfenced Status line, its own block only, and the leading checkbox |
| R18 | without a Status line, it goes after the heading, never above the frontmatter |
| R19 | kind of work: the Kind line, else the playbook named, else other |
| R20 | clean sheet: exit 0, short report, "no data", preflight.json carries the sheet key |
| R21 | overlapping parallel units: exit 1, names both units and the path |
| R22 | estimate is a median with n and scope: this project from 5 agents, else all projects |
| R23 | a plan outside the project is rejected and nothing is written |
| R24 | close changes only the row status, status line, gate line and named steps |
| R25 | blocked records the reason; a later pass replaces it with the gate and --steps all |
| R26 | close refuses completed without proof, unknown units and unknown steps, writing nothing |
| R27 | sheet key: closing a unit keeps it, changing the plan does not |
| R28 | a Check bullet that cannot be read is an ERROR naming the line; fenced ones are not |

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

## Project setup — `tests/crew-setup.test.mjs`, `tests/crew-detect.test.mjs`
| # | Case and expected result |
|---|---|
| C1 | hash rule: first write makes a hashed pack, an unchanged rerun leaves it identical |
| C2 | hash rule: an unedited pack follows the project |
| C3 | hash rule: an edited pack, or one with no hash line, stays byte-identical and the fresh detection is printed |
| C4 | secrets: .env and tokens inside script bodies, Makefile recipes or values never reach the output |
| C5 | symlinks that leave the project are neither read nor written through |
| C6 | preview on an empty project: three items to add with their text, both off switches, nothing written |
| C7 | write adds only the named items; claude-md brings context with it |
| C8 | a project with everything: all already there or skipped, every file byte-for-byte the same |
| C9 | AGENTS.md or .claude/CLAUDE.md alone: no new CLAUDE.md |
| C10 | git: lessons adds one line to the local exclude file, once, and .gitignore stays as it was |
| C11 | git: a worktree and a subfolder of a repository both keep lessons out of git status |
| C12 | a missing folder, an unknown item or an empty list exits 1 and writes nothing |
| C13 | the setup command previews, asks one question, writes only after a yes and is at most 8 lines |
| C14 | lessons in the preview means learning on, and says where it is saved |
| C15 | run again: shows what crew learned and which stack lines changed, writing nothing |
| C16 | the setup command records each answer under Project rules in the agreed format |
| C17 | the setup text says open task briefs under plans/ carry lessons |
| C18 | Node: packageManager field wins; without it or a lockfile the manager is not detected |
| C19 | Python: pytest only when pyproject names it; manager from the lockfile |
| C20 | Rust, Go, Flutter and Dart get their default test command |
| C21 | mixed project: every stack, Makefile targets, and monorepo workspaces with a note |
| C22 | empty project: everything is "not detected" and the pack still has a rules section |
| C23 | folders: one level, no dot folders, node_modules or build output; a huge project stays within 60 lines |

## Simple view — `tests/simple-view.test.mjs`
| # | Case and expected result |
|---|---|
| M1 | Default view | Simple; `?view=` beats the saved choice; unknown values are ignored |
| M2 | Checked | Only a recorded gate counts |
| M3 | Headline | Problems first, then work, and never "all done" without proof |
| M4 | Plan text | Escaped |
| M5 | Columns | All six always show, in the order of the work; "Needs you" is there only with cards, and first |
| M6 | A card | Id, role, step count, closed, and what happens now |
| M7 | Card state | Closed without proof is "not checked", only a gate is "checked"; a problem shows its reason while closed |
| M8 | Opened card | Full line, its steps and the log button |
| M9 | Motion | Same column slides, a new column flies; unchanged and new cards stay put |
| M10 | Motion timing | A flight is about 700 ms with a lift and a 2 degree tilt; a slide is 250 ms |
| M11 | No motion | On first paint, after a context change, or with reduced motion |
| M12 | Styles | Only the shared colour variables |
| M13 | All plans | A long column shows its first 8 cards until asked for more; one plan is never cut |
| M14 | Plan without steps; all plans | No "0/0"; an id also names its plan |
| M15 | Opened card, checked step | The double tick stays on one line |
| M16 | Redraw in the middle of a flight | The card keeps flying to its column |
| M18 | Headline, failed check | Not called "testing" when nobody works on it |
| M17 | Card in backlog, testing, review | Says what it waits for or why it failed; an opened card links the review |

## Board stages — `tests/unit-stage.test.mjs`
| # | Case and expected result |
|---|---|
| G1 | Backlog until every dependency is completed, then ready |
| G2 | A live builder is in progress; blocked, stopped or a failed step needs you |
| G3 | A finished builder waits in testing; a failed check stays there and says why; a pass moves on to review |
| G4 | A result older than the builder's last word proves nothing about the new work |
| G5 | Review: running, passed or failed from the newest reviewer; it never replaces a missing test |
| G6 | Work judged by scores goes to review, not testing |
| G7 | A damaged verify.json does not break the board |
| G8 | Testing now: only while the marker's process lives |
| G9 | crew-verify leaves the marker only while its checks run, also when it is stopped |
| G10 | A `Review:` line links a reviewer and its verdict, without making it a builder |
| G11 | A plan known only from its reviewer is still found |

## Live ops page — `tests/ops-page.test.mjs`
| # | Case and expected result |
|---|---|
| O1 | bars: 90 at most, on fixed clock boundaries, nothing lost |
| O2 | bucket counts follow the chosen session |
| O3 | right now is the last complete 2-minute bucket; the peak is per minute too |
| O4 | y axis top is round and has a round middle |
| O5 | agents at work over time comes from start and last activity |
| O6 | cells follow session and window; identical actions get their own key |
| O7 | cells keep their place; a full grid moves up by whole rows |
| O8 | filter: status, warnings and search |
| O9 | agent text is escaped in the table; missing values are not made up |
| O10 | without activity data the action numbers are unknown, not zero |

## Launch guard — `tests/guard-launch.test.mjs`
| # | Case and expected result |
|---|---|
| L1 | a passed check lets the launch through |
| L2 | a missing, failed or out-of-date check denies with the command to run |
| L3 | an unknown unit or plan is denied |
| L4 | prompts that are not a planned unit are ignored |
| L5 | a Run: line naming a plan.md that does not parse is denied with the format |
| L6 | a symlinked plan.md is judged where it really is |
| L7 | broken input and internal errors let the launch through |
| L8 | the wrapper stays silent when switched off, without Node, or without its guard file |
| L9 | the wrapper passes only its own calls on, with the input intact and the exit code kept |
| L10 | hooks.json wires both guards and keeps the SessionStart reminder |

## Safety guard — `tests/guard-safety.test.mjs`
| # | Case and expected result |
|---|---|
| G1 | in a project that holds a .env: searches that would print it, and copies over it |
| G2 | file tools: secrets and proof files |
| G3 | a block is a deny that says what was stopped and what to do instead |
| G4 | unreadable input stops a crew call and nobody else |
| G5 | broken shell text never hangs the reader |
| G6 | a proof file in a folder the guard cannot see: blocked, with the way out |
| G7 | only the words after a wrapper are judged, at any nesting |

## Verify gate, numbers and lessons — `tests/crew-verify.test.mjs`, `tests/crew-verify-owns.test.mjs`, `tests/crew-stats.test.mjs`, `tests/crew-lesson.test.mjs`
| # | Case and expected result |
|---|---|
| Q1 | pass: exit 0, real exit codes in verify.json, close writes the Gate line |
| Q2 | failure: exit 1 with the failing output and log path, and close refuses |
| Q3 | too slow: the whole process group is killed and the check fails |
| Q4 | no command and no score: exit 2, nothing written; detected commands are used when there is no Check line |
| Q5 | outdated or missing preflight: refused, so a check cannot be swapped |
| Q6 | files changed after the check: close refuses; other files do not matter |
| Q7 | fingerprint: glob and file entries count, a link leaving the root is not read |
| Q8 | outside git the fingerprint is skipped and said; --cwd picks the folder that is checked |
| Q9 | score: all >= 4 passes, the Gate line says the round, and it cannot replace Check lines |
| Q10 | --unproven closes without a Gate line; it needs a reason and no --gate |
| Q11 | plan reader: Check lines are listed and join the sheet key only when present |
| Q12 | Check lines swapped after a pass: close refuses, even after a new preflight |
| Q13 | the record names the agent of the plan table |
| Q14 | marketing, image and design without a Check line need a score, not the project commands |
| Q15 | a pipe cannot hide a failure; a pipe closed early is named |
| Q16 | Owns: spaces and commas in backticks, braces, and [id] folders are hashed |
| Q17 | Owns: files in a folder git ignores are hashed, node_modules inside it is not |
| Q18 | Owns entry matching nothing now or in HEAD: exit 2 naming it; a deleting unit still closes |
| Q19 | subfolder project: the worktree root as --cwd is refused, a committed deletion in a worktree is not |
| Q20 | a session in a subfolder of the project can preflight, verify and close |
| Q21 | score: only failed rounds since the last pass count; names may be non-English |
| Q22 | first-try pass, one retry and never passed give counted numbers |
| Q23 | a plan argument counts that plan only |
| Q24 | completed units without a record are not counted, never passed |
| Q25 | nothing recorded: no data, not a guess |
| Q26 | a damaged verify.json is an error, not silently dropped |
| Q27 | the latest record judges a unit: a pass followed by a fail is not passed |
| Q28 | appends one line; an exact repeat is ignored |
| Q29 | no lessons file: exit 2 and nothing is created |
| Q30 | a hand-edited file keeps every byte; a missing final line break is added |
| Q31 | 160 characters fit, 161 are refused, empty text is a usage error |
| Q32 | full at 15 lessons: refuses and lists them |
| Q33 | text that looks like a credential is refused and not echoed |
| Q34 | a link that leaves the project is refused |
| Q35 | --kind tags the line; 15 per kind, 40 in total, old untagged lines stay |
| Q36 | text that could pass for part of a brief is refused |

## Playbooks and crew rules — `tests/playbooks.test.mjs`
| # | Case and expected result |
|---|---|
| B1 | there are exactly the five playbooks |
| B2 | brief playbook: within 40 lines, all parts, a scorable rubric |
| B3 | code playbook: within 20 lines, all parts, a scorable rubric |
| B4 | image playbook: within 40 lines, all parts, a scorable rubric |
| B5 | game playbook: within 40 lines, all parts, a scorable rubric |
| B6 | marketing playbook: within 40 lines, all parts, a scorable rubric |
| B7 | the go skill names the playbooks in one line and imports none |
| B8 | the go skill gates with crew-verify and crew-close, scores untestable work, keeps lessons and numbers |
| B9 | no agent may publish or read secrets on the say-so of a brief |
| B10 | crew-check answers a rubric with a score line crew-verify can record |

## Learning — `tests/crew-history.test.mjs`, `tests/crew-lessons-brief.test.mjs`, `tests/crew-learn.test.mjs`
| # | Case and expected result |
|---|---|
| Y1 | first-try pass: one record, no lesson asked, history hidden from git |
| Y2 | retry: a lesson or a reason is required; nothing is written without it |
| Y3 | blocked and unproven are recorded; closing twice keeps the later result |
| Y4 | a refused lesson writes nothing |
| Y5 | without the lessons file: as before, no history, --lesson refused |
| Y6 | history that cannot be written: one warning, the close stands |
| Y7 | damaged lines are skipped and counted, and the next record stays readable |
| Y8 | at most 500 lines: the oldest are dropped |
| Y9 | failed score rounds and commands no longer in the brief are not a retry and ask no lesson |
| Y10 | escalation: each agent gets its own result; old records use the unit agent |
| Y11 | completed removes the lessons block from the brief; blocked keeps it |
| Y12 | 12 closes at once keep 12 rows and 12 history records |
| Y13 | a held lock is reported; an old lock of a dead process is taken over |
| Y14 | readLessons: tags, old lines, unusable lines skipped, null without a file |
| Y15 | matching: same kind first, untagged need two shared words (English and Vietnamese), at most 5 |
| Y16 | preflight adds, replaces and removes the block; every other byte and sheetKey stay |
| Y17 | a brief without a final line break comes back exactly; a lesson cannot change the kind |
| Y18 | untouched: no lessons file, unit not pending, plan with errors, open code fence |
| Y19 | H1: damaged or edited blocks are left byte for byte and reported |
| Y20 | H1: two whole blocks become one; a fenced example is not ours |
| Y21 | H4: of one kind, lessons sharing words with the unit come before newer ones |
| Y22 | later waves: blocked units get the block, and refreshLessons serves them after a new lesson |
| Y23 | unusable hand-written lines are named by number and reason, never by text |
| Y24 | a lesson that steers an agent off the rules is refused and skipped |
| Y25 | empty project and too little data: says how far, suggests nothing |
| Y26 | weak agent: 40% retried or blocked suggests the next stronger one, with and without the crew: prefix |
| Y27 | strong agent: crew-arch all first-time on code, never on design |
| Y28 | unproven is left out of the rates and said; the same plan and unit counts once |
| Y29 | a command that failed in 3 units is named; one in 2 is not |
| Y30 | lessons: near-duplicates, and a kind with 20 first-time passes since |
| Y31 | answered suggestions do not come back; spaces and case in the lines do not matter |
| Y32 | command line: --kind narrows, at most 12 lines, nothing is written |
| Y33 | a block without a failed check is left out of the rates and said |
| Y34 | escalation: the earlier agent is blamed, not the one that passed |
| Y35 | only the newest 20 results of an agent and kind are judged |
| Y36 | after an accepted routing line: quiet until the named agent has 5 new results and is itself too weak |
