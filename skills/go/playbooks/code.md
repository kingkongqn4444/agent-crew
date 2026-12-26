# Playbook: code
## When
A unit answers review comments, or a work branch or worktree is being closed.
## Ask
The comments in full; the base branch; whether the user wants merge, pull request or keep.
## Steps
1. Check each comment against the code before changing anything. Wrong for this code: say why, with the line.
2. One comment unclear: ask before fixing any that depend on it.
3. Fix one comment, run its tests, then take the next.
4. Add nothing unasked. A reviewer wants a feature "done properly": search for callers first; none means propose removing it.
5. Closing: tests pass, then `git status`. Keep every uncommitted and untracked file unless the user names it for deletion.
6. Merge, pull request or discard is the user's choice. No answer: keep the branch.
## Rubric
- comments: 2 = all applied unread; 4 = each one fixed or refused with evidence.
- scope: 2 = extra changes slipped in; 4 = the diff holds only what the comments need.
- safety: 2 = a worktree removed with loose files; 4 = every file committed, kept or deleted on request.
## Stop
- A comment conflicts with a decision the user made: ask the user.
- Tests fail at closing: report them, do not merge.
