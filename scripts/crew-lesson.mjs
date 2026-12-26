#!/usr/bin/env node
// Remember one mistake: crew-lesson.mjs "<what went wrong> -> <rule for next time>"
// Appends to .claude/crew-lessons.md only if setup created it. Exit 0 added or already there, 1 refused, 2 cannot.
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from '../monitor/run-sheet-files.mjs';
import { inside } from './crew-detect.mjs';

const FILE = '.claude/crew-lessons.md';
const MAX_LESSONS = 15, MAX_CHARS = 160;
const CREDENTIALS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(sk-|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}/,
  /(password|passwd|token|secret|api[_-]?key)\s*=\s*["']?[^\s"']{4,}/i,
];

class Refusal extends Error {}

function lessonsFile(root) {
  const file = path.join(root, FILE);
  if (!fs.existsSync(file)) throw new Error(`no ${FILE} in this project: run crew setup and choose lessons first`);
  if (!inside(root, file)) throw new Error(`${FILE} links outside the project`);
  if (!fs.statSync(file).isFile()) throw new Error(`${FILE} is not a regular file`);
  return file;
}

function add(argv) {
  const text = argv.join(' ').replace(/\s+/g, ' ').trim().replace(/^- /, '');
  if (!text) throw new Error('usage: crew-lesson.mjs "<what went wrong> -> <rule for next time>"');
  // Never echoed: the refused text must not end up in a transcript a second time.
  if (CREDENTIALS.some((p) => p.test(text))) throw new Refusal('refused: the text looks like a key or token, write the lesson without it');
  if (text.length > MAX_CHARS) throw new Refusal(`refused: ${text.length} characters, the limit is ${MAX_CHARS}`);
  const file = lessonsFile(projectRoot());
  const old = fs.readFileSync(file, 'utf8');
  const lessons = old.split(/\r?\n/).filter((l) => l.startsWith('- '));
  if (lessons.some((l) => l.slice(2).trim() === text)) return 'lesson already there';
  if (lessons.length >= MAX_LESSONS) {
    throw new Refusal(`refused: ${FILE} is full (${lessons.length} of ${MAX_LESSONS}), merge some first:\n${lessons.join('\n')}`);
  }
  fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}- ${text}\n`);
  return `lesson added (${lessons.length + 1} of ${MAX_LESSONS})`;
}

try {
  console.log(add(process.argv.slice(2)));
} catch (e) {
  console.error(`crew-lesson: ${e.message}`);
  process.exitCode = e instanceof Refusal ? 1 : 2;
}
