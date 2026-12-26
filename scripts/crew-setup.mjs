#!/usr/bin/env node
// /crew:setup: writes <project>/.claude/crew-context.md and never overwrites a pack the user has edited.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { detect, render, inside } from './crew-detect.mjs';

const HEADER = /^<!-- crew-context sha256:([0-9a-f]{64}) -->\n/;
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const stat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };

/** Writes the pack and returns null, or returns why it must not be written. */
function write(root, body) {
  const dir = path.join(root, '.claude'), file = path.join(dir, 'crew-context.md');
  if (stat(dir)?.isSymbolicLink() && !(fs.existsSync(dir) && inside(root, dir))) return '.claude is a link that leaves the project';
  const st = stat(file);
  if (st) {
    if (!st.isFile()) return 'crew-context.md is not a regular file';
    const old = fs.readFileSync(file, 'utf8');
    const m = old.match(HEADER);
    if (!m || m[1] !== sha(old.slice(m[0].length))) return 'crew-context.md has your edits (or no hash line)';
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `<!-- crew-context sha256:${sha(body)} -->\n${body}`);
  return null;
}

const root = path.resolve(process.argv[2] || '.');
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`crew-setup: not a folder: ${root}`);
  process.exit(1);
}
const body = render(detect(root));
const refused = write(root, body);
console.log(refused ? `Not written: ${refused}. Fresh detection:\n` : 'Written: .claude/crew-context.md\n');
console.log(body);
