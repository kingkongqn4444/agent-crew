---
name: go
description: "Run background agents cheaply and fast: split work into short narrow units, route each to the right crew agent (crew-arch Opus / crew-dev Sonnet / crew-art Sonnet / crew-run Haiku / crew-check Sonnet read-only), keep contexts small, verify deterministically, escalate only on failure, report once. Use whenever a job needs more than one agent or a long agent run."
argument-hint: "[plan file or task description]"
user-invocable: true
---

# Crew orchestration (cost-aware multi-agent)

## Why it works
For agents, about 99% of tokens are **context re-reads**: every tool call re-reads the whole conversation, so cost ≈ steps × context size. The levers, in order:
1. fewer steps per agent;
2. small tool results;
3. few, small images;
4. short-lived agents;
5. a cheap model for routine work.

## 1. Split
- One agent = one deliverable in **≤ 60 tool calls**. Bigger jobs split per unit (module, chapter, page, asset batch).
- Loops belong in scripts: if a step repeats per item, the agent writes or uses a script that handles every item in one run.
- Dependent units run in sequence; independent units run in parallel, **max 4 at once**, each owning distinct files.
- **Parallel code work gets its own git worktree** so agents never step on each other's checkout: launch the agent with worktree isolation when the Agent tool offers it, or create one yourself (`git worktree add ../<repo>-<unit> -b crew/<unit>`) and put its path in the brief. Merge a unit's branch back only after its verify gate passes, then `git worktree remove` it. Read-only agents (`crew-check`) don't need one.
- The orchestrator writes a **context pack** per job (≤ 60 lines: paths, decisions, formats, commands) so agents don't read long docs.

## 2. Route
| Agent | Model / effort | For |
|---|---|---|
| `crew-arch` | Opus / high | design, data-safety, tricky math, first-of-a-kind pipeline, unknown bug (root cause before fix), final review |
| `crew-dev` | Sonnet / medium | code from a written spec, test first (red, then green) |
| `crew-art` | Sonnet / medium | asset pipelines (generation, cutting, conversion, contact sheets) |
| `crew-run` | Haiku / low | builds/tests + obvious fixes, running scripts, cleanup, regenerating files |
| `crew-check` | Sonnet / low, read-only | visual or diff QA → two-pass verdict (spec, then quality), ≤ 15 lines; keeps images out of long contexts |

Pipeline:
1. Plan once (architect or orchestrator).
2. Execute cheap (builder/artist, runner for tails).
3. Verify: pass the **verify gate** (section 3) before anything is called done.
4. **Escalate only on failure**: 2 failures on Haiku move to Sonnet, 2 on Sonnet move to the architect.
5. One architect review of the combined diff before release.

## 3. Verify gate (before reporting done)
A unit is done only when this gate passes; the agent's own "done" does not count.
1. `crew-run` runs the project's checks for the touched area through quiet-run (type-check/build, targeted tests, lint; the full suite once per batch) and reports each command with its exit code.
2. If the unit changed visuals or a risky diff, `crew-check` gets the diff path, the brief, the check results and small previews, and returns `Spec: PASS|FAIL` and `Quality: PASS|FAIL` plus at most 5 concrete problems.
3. Code units also show their test-first evidence: the test that failed before the change and passes after it (or the reason no test fits).
4. All exit codes 0 and both passes `PASS`: mark the unit done. Otherwise send the failure output back to the owning agent (same model), and apply the escalation rule after 2 failures.
5. The report to the human lists the evidence: commands, exit codes, verdict. Never "should work".

## 4. Context discipline (already in each crew agent's standing rules)
- Noisy commands go through `${CLAUDE_PLUGIN_ROOT}/scripts/quiet-run.sh`.
- Images go through `${CLAUDE_PLUGIN_ROOT}/scripts/peek-image.sh`.
- Grep before reading; batch commands.
- Hand off at about 100K context; a fresh agent from a handoff is cheaper than continuing a bloated one.

## 5. Brief template (≤ 40 lines)
1. Goal plus the context-pack path.
2. Files this agent owns (and its worktree path, if any), and what other agents are doing.
3. Decisions already made.
4. Deliverables and done-criteria (which tests/checks must pass).
5. Forbidden actions for this project (deploy, prod data, secrets, publishing).

## 6. Orchestrator habits
- Resume a turn-limited agent while its context is small; otherwise spawn fresh from its handoff.
- Answer small reversible questions yourself and record them. Escalate to the human only for budget, visible design picks, anything live, and destructive actions.
- Don't read agent transcripts; wait for the final report and spot-check one thing.
- Report to the human once per finished batch, after its verify gate passed.
- To stop everything: stop every agent and background shell, then check for leftover processes.

## 7. Watch
`/crew:watch` starts a local dashboard at http://localhost:4790: per-agent status, model, steps, tokens re-read (the real cost) and written, a context-fill bar, last steps, a timeline, **waste warnings** (agents past 100K context without a handoff, over 60 steps, oversized tool results or full-size images), and the plan board (`plans/*/plan.md` phase tables, if present). Fix the habit behind each warning in the next brief.
