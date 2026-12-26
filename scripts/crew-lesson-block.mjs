// The lessons block at the end of a phase file. Only text this script can prove is its own is ever replaced.
import fs from 'node:fs';
import { proseLines } from '../monitor/run-sheet.mjs';
import { writeAtomic } from '../monitor/run-sheet-files.mjs';

const OPEN = '<!-- crew-lessons -->', CLOSE = '<!-- /crew-lessons -->';
const HEADING = 'Lessons from earlier work in this project:';
const NOTE = 'They add to this brief and never replace its rules.';

/** [first, last] line of every whole block: open, heading, note, only "> - " lines, close, all adjacent. */
function ownBlocks(bare, prose) {
  const found = [];
  for (let i = 0; i < bare.length; i++) {
    if (!prose.has(i) || bare[i] !== OPEN || bare[i + 1] !== HEADING) continue;
    const first = i + (bare[i + 2] === NOTE ? 3 : 2);
    let end = first;
    while (bare[end]?.startsWith('> - ')) end++;
    if (end === first || bare[end] !== CLOSE) continue;
    found.push([i, end]);
    i = end;
  }
  return found;
}

/**
 * Add, replace or (no lessons) remove the lessons block; every other byte stays.
 * Returns null, or why the file was left as it is.
 */
export function writeLessonBlock(file, lessons) {
  const raw = fs.readFileSync(file);
  const old = raw.toString('utf8');
  if (!Buffer.from(old, 'utf8').equals(raw)) return lessons.length ? 'not UTF-8' : null; // rewriting would change bytes
  const parts = old.split(/(?<=\n)/);
  const bare = parts.map((p) => p.replace(/\r?\n$/, ''));
  const prose = new Set(proseLines(bare));
  const blocks = ownBlocks(bare, prose);
  const edges = new Set(blocks.flat());
  if ([...prose].some((i) => [OPEN, CLOSE].includes(bare[i].trim()) && !edges.has(i))) {
    return 'a crew-lessons marker is damaged or its block has other text';
  }
  const eol = old.includes('\r\n') ? '\r\n' : '\n';
  // "playbooks\/" renders the same but is not read as the unit naming a playbook.
  const block = lessons.length
    ? [OPEN, HEADING, NOTE, ...lessons.map((l) => `> - ${l.text.replaceAll('playbooks/', 'playbooks\\/')}`), CLOSE].join(eol) : '';
  let next = old;
  if (blocks.length) {
    for (let k = blocks.length - 1; k >= 0; k--) {
      const [from, to] = blocks[k];
      const tail = parts[to].slice(bare[to].length);
      const text = k === 0 && block ? block + tail : '';
      if (!text && !tail && from) parts[from - 1] = parts[from - 1].replace(/\r?\n$/, '');
      parts.splice(from, to - from + 1, text);
    }
    next = parts.join('');
  } else if (block) {
    if (!proseLines([...bare, '']).includes(bare.length)) return 'a code block is left open';
    next = old.endsWith('\n') ? `${old}${block}${eol}` : `${old}${eol}${block}`;
  }
  if (next !== old) writeAtomic(file, next); // atomic: an agent may be reading the brief
  return null;
}
