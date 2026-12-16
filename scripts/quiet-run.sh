#!/bin/bash
# Run a noisy command: full output goes to a log file, only the tail (+ matching lines) and the exit code are printed.
# Every tool result stays in an agent's context and is re-read on each later step, so small results = big savings.
#   quiet-run.sh [-n LINES] [-g REGEX] -- <command...>
set -u
n=15; g=""
while [ $# -gt 0 ]; do case "$1" in -n) n="$2"; shift 2;; -g) g="$2"; shift 2;; --) shift; break;; *) break;; esac; done
dir="${AGENT_CREW_TMP:-${TMPDIR:-/tmp}/agent-crew}/logs"; mkdir -p "$dir"
log="$dir/$(date +%H%M%S)-$$.log"
"$@" > "$log" 2>&1; code=$?
if [ -n "$g" ]; then grep -E "$g" "$log" | head -40; echo "---"; fi
tail -n "$n" "$log"
echo "[exit $code] full log: $log ($(wc -l < "$log" | tr -d ' ') lines)"
exit $code
