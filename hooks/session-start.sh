#!/bin/bash
# SessionStart hook: prints a short crew reminder; Claude Code adds stdout to the session context.
# Runs on startup, /clear and compaction, so the routing rules survive a compacted context.
# Turn it off with CREW_HOOK=off.
[ "${CREW_HOOK:-on}" = "off" ] && exit 0
cat <<'TXT'
crew plugin is installed (cost-aware agents). When a job needs more than one agent or a long agent run, use the `crew:go` skill (run sheet + preflight before any launch).
Route by cost: crew-run (Haiku) builds/tests/scripts/cleanup · crew-dev (Sonnet) code from a spec · crew-art (Sonnet) asset pipelines · crew-check (Sonnet, read-only) image/diff verdicts · crew-arch (Opus) only for design, data safety, unknown bugs, final review.
Rules: ≤ 60 tool calls per agent, max 4 in parallel with distinct files, escalate a model only after 2 failures, hand off at ~100K context, wrap noisy commands with quiet-run.sh and images with peek-image.sh.
Done only after crew-verify passed (the main session runs it) and crew-close recorded it. Test first; root cause before a fix; one worktree per parallel code agent.
TXT
