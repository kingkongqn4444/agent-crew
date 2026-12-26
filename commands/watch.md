---
description: Start the local agent dashboard (run report with live step ticks, readable agent log, token spend) at http://localhost:4790
---
Start the agent-crew dashboard in the background for the current project folder and open it:

1. Run in the background: `AGENT_CREW_PROJECT="$PWD" node "${CLAUDE_PLUGIN_ROOT}/monitor/agent-monitor-server.mjs"`. Optional flags: `--port N`, `--hours N`, `--plan path/to/plan.md`, `--only-this-project` (default shows sessions and agents of every project; the run report follows the running plan).
2. Open http://localhost:4790 (macOS: `open http://localhost:4790`).
3. Tell the user it is read-only, binds to 127.0.0.1 only, and reads Claude Code's local agent transcripts.
