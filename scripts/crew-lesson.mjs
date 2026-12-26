#!/usr/bin/env node
// Remember one mistake: crew-lesson.mjs [--kind <kind>] "<what went wrong> -> <rule for next time>"
// Appends to .claude/crew-lessons.md only if setup created it. Exit 0 added or already there, 1 refused, 2 cannot.
import { projectRoot } from '../monitor/run-sheet-files.mjs';
import { addLesson, readLessons, Refusal, MAX_LESSONS } from './crew-lessons-file.mjs';

const USAGE = 'usage: crew-lesson.mjs [--kind <kind>] "<what went wrong> -> <rule for next time>"';

function add(argv) {
  const flag = argv[0] === '--kind';
  const kind = flag ? argv[1] : undefined;
  const text = argv.slice(flag ? 2 : 0).join(' ');
  if (!text.trim() || (flag && !kind)) throw new Error(USAGE);
  const root = projectRoot();
  if (addLesson(root, { kind, text }) === 'already there') return 'lesson already there';
  return `lesson added (${readLessons(root).length} of ${MAX_LESSONS})`;
}

try {
  console.log(add(process.argv.slice(2)));
} catch (e) {
  console.error(`crew-lesson: ${e.message}`);
  process.exitCode = e instanceof Refusal ? 1 : 2;
}
