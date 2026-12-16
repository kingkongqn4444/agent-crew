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
- The orchestrator writes a **context pack** per job (≤ 60 lines: paths, decisions, formats, commands) so agents don't read long docs.

## 2. Route
| Agent | Model / effort | For |
|---|---|---|
| `crew-arch` | Opus / high | design, data-safety, tricky math, first-of-a-kind pipeline, unknown bug, final review |
| `crew-dev` | Sonnet / medium | code from a written spec |
| `crew-art` | Sonnet / medium | asset pipelines (generation, cutting, conversion, contact sheets) |
| `crew-run` | Haiku / low | builds/tests + obvious fixes, running scripts, cleanup, regenerating files |
| `crew-check` | Sonnet / low, read-only | visual or diff QA → ≤ 15-line verdict (keeps images out of long contexts) |

Pipeline:
1. Plan once (architect or orchestrator).
2. Execute cheap (builder/artist, runner for tails).
3. Verify with tests, scripts and diffs first, inspector for visuals.
4. **Escalate only on failure**: 2 failures on Haiku move to Sonnet, 2 on Sonnet move to the architect.
5. One architect review of the combined diff before release.

## 3. Context discipline (already in each crew agent's standing rules)
- Noisy commands go through `${CLAUDE_PLUGIN_ROOT}/scripts/quiet-run.sh`.
- Images go through `${CLAUDE_PLUGIN_ROOT}/scripts/peek-image.sh`.
- Grep before reading; batch commands.
- Hand off at about 100K context; a fresh agent from a handoff is cheaper than continuing a bloated one.

## 4. Brief template (≤ 40 lines)
1. Goal plus the context-pack path.
2. Files this agent owns, and what other agents are doing.
3. Decisions already made.
4. Deliverables and done-criteria (which tests/checks must pass).
5. Forbidden actions for this project (deploy, prod data, secrets, publishing).

## 5. Orchestrator habits
- Resume a turn-limited agent while its context is small; otherwise spawn fresh from its handoff.
- Answer small reversible questions yourself and record them. Escalate to the human only for budget, visible design picks, anything live, and destructive actions.
- Don't read agent transcripts; wait for the final report and spot-check one thing.
- Report to the human once per finished batch.
- To stop everything: stop every agent and background shell, then check for leftover processes.

## 6. Watch
`/crew:watch` starts a local dashboard at http://localhost:4790: per-agent status, model, steps, tokens re-read (the real cost) and written, a context-fill bar, last steps, a timeline, and the plan board (`plans/*/plan.md` phase tables, if present).
