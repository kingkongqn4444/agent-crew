#!/bin/bash
# PreToolUse wrapper: crew-guard.sh launch|safety. It runs on every tool call of every session, so it
# leaves at once unless the call is meant for that guard; only then is Node started (guard-<name>.mjs).
# Turn a guard off with CREW_LAUNCH_GUARD=off or CREW_SAFETY_GUARD=off.
case "$1" in
  launch) switch=$CREW_LAUNCH_GUARD; needle='Run:' ;;
  safety) switch=$CREW_SAFETY_GUARD; needle='crew:' ;;
  *) exit 0 ;;
esac
[ "$switch" = "off" ] && exit 0
input=$(cat)
case "$input" in *"$needle"*) ;; *) exit 0 ;; esac
command -v node >/dev/null 2>&1 || exit 0
guard="${0%/*}/guard-$1.mjs"
[ -f "$guard" ] || exit 0
printf '%s' "$input" | node "$guard"
