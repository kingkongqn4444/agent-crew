# Playbook: brief

## When
The request is too vague to write a phase file: you would have to guess what to make or how to tell it is finished. A small, clear request skips this page.

## Ask
Read the project first. Ask only what it cannot tell you, one question per message, with the answer you would pick.
- Goal: what should be different for whom when this is done?
- Facts: names, numbers, links, examples the user likes or hates.
- Files: what may change, and what must stay as it is?
- Done-check: what will the user look at or run to accept it?
- Limits: budget, deadline, tools, anything that needs their yes.

## Steps
1. Say the goal back in one sentence and get it confirmed.
2. List every choice still open. Ask it, or decide it and write it under "Decisions". None stays unsaid.
3. If two approaches cost or look very different, show both and recommend one.
4. Write the phase file so an agent with no chat history can do it: goal, facts, files, done-check, limits.
5. Give each testable result a line of its own, one backticked command per line:
   - Check: `npm test`
   A command must be able to fail when the result is bad. If only taste can judge it (copy, art), write no Check line and name the rubric.
6. Split any unit that needs more than 60 tool calls.

## Rubric
- goal: 2 = names an activity ("improve the page"); 4 = names the result and who it is for.
- facts: 2 = the agent must search or invent them; 4 = every fact is in the file or at a path it names.
- done-check: 2 = "looks good"; 4 = a command with an exit code, or a rubric with named criteria.
- limits: 2 = none written; 4 = owned files and forbidden actions are listed.

## Stop
- The user has not answered a question about budget, anything live, or deleting: do not launch.
- Two answers contradict each other: show both and ask which holds.
- The request is really several projects: propose the split before briefing any of them.
