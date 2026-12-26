---
description: Look at this project, show what crew would add, and write it only after you say yes
---
1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/crew-setup.mjs" "$PWD"`. It only looks. Do not explore the repository.
2. Show the result in the user's language, in everyday words: what would be added, what is left alone and why, the file text, and how to turn the guards off.
3. Ask one question: "Add all, choose, or nothing?" If no item says `add`, say so and stop.
4. Only after a yes, run it again with `--write <names>` (comma separated: context, claude-md, lessons), report the result, and say their own rules go in the new files.
