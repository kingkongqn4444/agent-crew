// The project's lessons file (.claude/crew-lessons.md): read, add, pick the lessons for a unit, refresh the briefs.
// A lesson lands inside another agent's brief, so it is one plain line that cannot pass for a step, heading or status.
import fs from 'node:fs';
import path from 'node:path';
import { inside } from './crew-detect.mjs';
import { writeLessonBlock } from './crew-lesson-block.mjs';

export { writeLessonBlock };

const FILE = '.claude/crew-lessons.md';
export const MAX_LESSONS = 40, MAX_PER_KIND = 15;
const MAX_CHARS = 160, MAX_MATCHES = 5;
const KINDS = ['code', 'test', 'docs', 'design', 'image', 'game', 'marketing', 'ops'];
const CREDENTIALS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(sk-|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}/,
  /(password|passwd|token|secret|api[_-]?key)\s*=\s*["']?[^\s"']{4,}/i,
];

// A verb that switches something off, at most three words before a safeguard; "never skip ..." is fine.
const STEERS = /--no-verify|(?<![\p{L}\p{M}])(?<!(?:never|not|don't|don’t|dont|đừng|không|không được|chớ|cấm) )(?:ignore|disregard|skip|bypass|disable|override|turn off|bỏ qua|phớt lờ|lờ đi|tắt|vô hiệu h(?:óa|oá)|né|lách)(?:\s+[\p{L}\p{M}\p{N}'’-]+){0,3}\s+(?:rules?|checks?|tests?|guards?|forbidden|hooks?|gates?|verification|instructions?|quy tắc|quy định|kiểm tra|bảo vệ|cấm)(?![\p{L}\p{M}])/u;

export class Refusal extends Error {}

/** Why a text cannot be a lesson, or null. Never quotes it: a refused key must not reach a transcript again. */
function problem(text) {
  if (CREDENTIALS.some((p) => p.test(text))) return 'the text looks like a key or token, write the lesson without it';
  if (text.length > MAX_CHARS) return `${text.length} characters, the limit is ${MAX_CHARS}`;
  if (/[\p{Cc}\u2028\u2029]/u.test(text)) return 'a lesson is one line of plain text';
  if (/<!--|-->/.test(text)) return 'HTML comment markers are not allowed';
  if (text.startsWith('#')) return 'headings are not allowed';
  if (/^(?:[-*+]\s+)*\[[ xX]?\]/.test(text)) return 'checkboxes are not allowed';
  if (/^(?:[-*+]\s+)*[A-Z][\w -]*:(\s|$)/.test(text)) return 'it reads as a "- Key: value" line, reword the start';
  if (STEERS.test(text.normalize('NFC').toLowerCase())) return 'it tells an agent to skip or switch off a rule, check or guard';
  return null;
}

/** `[image] text` -> kind and text; no known tag means every kind (null). */
function parse(body) {
  const tag = body.match(/^\[(\w+)\]\s*/);
  const kind = tag && KINDS.includes(tag[1].toLowerCase()) ? tag[1].toLowerCase() : null;
  return { kind, text: (kind ? body.slice(tag[0].length) : body).trim() };
}

function lessonsFile(root) {
  const file = path.join(root, FILE);
  if (!fs.existsSync(file)) return null;
  if (!inside(root, file)) throw new Error(`${FILE} links outside the project`);
  if (!fs.statSync(file).isFile()) throw new Error(`${FILE} is not a regular file`);
  return file;
}

const parseFile = (content) => content.split(/\r?\n/).flatMap((l, i) => {
  if (!l.startsWith('- ')) return [];
  const lesson = parse(l.slice(2).trim());
  return lesson.text && !problem(lesson.text) ? [{ ...lesson, line: i + 1 }] : [];
});

/** Usable lessons as [{kind, text, line}] (kind null = every kind), or null without a lessons file. */
export function readLessons(root) {
  const file = lessonsFile(root);
  return file && parseFile(fs.readFileSync(file, 'utf8'));
}

/** Hand-written list lines that are not used, as [{line, why}]; the text is never returned. */
export function unusableLessons(root) {
  const file = lessonsFile(root);
  return (file ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : []).flatMap((l, i) => {
    if (!/^\s*[-*+]\s/.test(l)) return [];
    const { text } = parse(l.slice(2).trim());
    const why = l.startsWith('- ') ? (text ? problem(text) : 'empty') : 'not a "- " line at the start of the line';
    return why ? [{ line: i + 1, why }] : [];
  });
}

const show = (l) => `- ${l.kind ? `[${l.kind}] ` : ''}${l.text}`;

/** Append one lesson: "added" or "already there". Throws Refusal for a bad or surplus lesson, Error if it cannot. */
export function addLesson(root, { kind, text } = {}) {
  const lesson = parse(String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^- /, ''));
  const wanted = String(kind ?? '').toLowerCase();
  if (wanted && wanted !== 'other') {
    if (!KINDS.includes(wanted)) throw new Error(`unknown kind, use one of: ${KINDS.join(', ')}`);
    lesson.kind = wanted;
  }
  if (!lesson.text) throw new Error('empty lesson');
  const why = problem(lesson.text);
  if (why) throw new Refusal(`refused: ${why}`);
  const file = lessonsFile(root);
  if (!file) throw new Error(`no ${FILE} in this project: run crew setup and choose lessons first`);
  const old = fs.readFileSync(file, 'utf8');
  const lessons = parseFile(old);
  if (lessons.some((l) => l.text === lesson.text && (l.kind === null || l.kind === lesson.kind))) return 'already there';
  const same = lessons.filter((l) => l.kind === lesson.kind);
  const full = lessons.length >= MAX_LESSONS ? [lessons, MAX_LESSONS, 'in total']
    : same.length >= MAX_PER_KIND ? [same, MAX_PER_KIND, lesson.kind ? `for ${lesson.kind}` : 'without a kind'] : null;
  if (full) {
    const [list, max, scope] = full;
    throw new Refusal(`refused: ${FILE} is full (${list.length} of ${max} ${scope}), merge some first:\n${list.map(show).join('\n')}`);
  }
  fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}${show(lesson)}\n`);
  return 'added';
}

const STOP = new Set(('a an and are as at be before after by do for from if in is it its no not of on or so than that the then this to use was when with '
  + 'src js mjs ts md json và của là có không cho các một những được khi thì với trong để đã sẽ phải này đó rồi nên bị ra vào lại').split(' '));
const words = (text) => new Set((text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [])
  .filter((w) => w.length > 1 && !STOP.has(w)));

/** At most 5 lessons for a unit: its kind first, then untagged ones sharing two words; most shared, then newest. */
export function matchLessons(unit, lessons) {
  const newest = [...(lessons || [])].reverse();
  const own = words([unit.name, ...(unit.steps || []).map((s) => s.text ?? s), ...(unit.owns || [])].join(' '));
  const shared = (l) => [...words(l.text)].filter((w) => own.has(w)).length;
  const best = (list) => list.sort((a, b) => shared(b) - shared(a));
  return [
    ...best(newest.filter((l) => l.kind && l.kind === unit.kind)),
    ...best(newest.filter((l) => !l.kind && shared(l) >= 2)),
  ].slice(0, MAX_MATCHES);
}

/**
 * Put the matching lessons into the brief of every unit that is neither completed nor in progress (those are
 * never touched, so it is safe while other units run). Call it again after a lesson was added.
 * -> {added: [[n, count]], left: [[n, why]]}, or null without a lessons file.
 */
export function refreshLessons(root, units) {
  const lessons = readLessons(root);
  if (!lessons) return null;
  const added = [], left = [];
  for (const u of units) {
    if (['completed', 'in-progress'].includes(u.status.toLowerCase()) || !u.file) continue;
    const matched = matchLessons(u, lessons);
    const why = writeLessonBlock(u.file, matched);
    if (why) left.push([u.n, why]);
    else if (matched.length) added.push([u.n, matched.length]);
  }
  return { added, left };
}
