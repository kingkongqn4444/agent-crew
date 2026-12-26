#!/usr/bin/env node
// /crew:setup: `<dir>` only previews; `<dir> --write <items>` adds the named items. A file the user has is never changed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { detect, render, inside } from './crew-detect.mjs';

const HEADER = /^<!-- crew-context sha256:([0-9a-f]{64}) -->\n/;
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const stat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };

const FILES = { context: '.claude/crew-context.md', 'claude-md': 'CLAUDE.md', lessons: '.claude/crew-lessons.md' };
const LESSONS_TEXT = '# Crew lessons\n\nShort notes about mistakes worth not repeating. This file stays on this machine.\n';
const GUARDS = [
  'Guards are on. To turn one off, set this environment variable before starting Claude Code:',
  '  CREW_LAUNCH_GUARD=off  (launch guard)',
  '  CREW_SAFETY_GUARD=off  (safety guard)',
].join('\n');

const add = (text, note) => ({ state: 'add', text, note });
const there = { state: 'already there' };
const skip = (why) => ({ state: `skipped: ${why}` });

/** Why nothing may be created under .claude/, or null. */
function blockedFolder(root) {
  const dir = path.join(root, '.claude'), st = stat(dir);
  if (!st || st.isDirectory()) return null;
  if (!st.isSymbolicLink()) return '.claude is not a folder';
  return fs.existsSync(dir) && fs.statSync(dir).isDirectory() && inside(root, dir) ? null : '.claude is a link that leaves the project';
}

/** The pack may also be refreshed while its hash line still matches (the user has not edited it). */
function planContext(root, body) {
  const blocked = blockedFolder(root);
  if (blocked) return { ...skip(blocked), unusable: true };
  const file = path.join(root, FILES.context), st = stat(file);
  const text = `<!-- crew-context sha256:${sha(body)} -->\n${body}`;
  if (!st) return add(text);
  if (!st.isFile()) return { ...skip('crew-context.md is not a regular file'), unusable: true };
  const old = fs.readFileSync(file, 'utf8');
  const m = old.match(HEADER);
  if (!m || m[1] !== sha(old.slice(m[0].length))) return skip('crew-context.md has your edits (or no hash line)');
  return old === text ? there : { ...add(text, 'updates the pack you have not edited'), refresh: true };
}

function planClaudeMd(root, context) {
  if (stat(path.join(root, 'CLAUDE.md')) || stat(path.join(root, '.claude/CLAUDE.md'))) return there;
  if (stat(path.join(root, 'AGENTS.md'))) return skip('you have AGENTS.md, which Claude Code can read by itself');
  if (context.unusable) return skip(`it imports ${FILES.context}, which cannot be written`);
  const name = path.basename(root).replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '-') || 'Project';
  return add(`# ${name}\n\nOne line about this project: (fill this in)\n\n@${FILES.context}\n\n## My rules\n`);
}

function planLessons(root) {
  const blocked = blockedFolder(root);
  if (blocked) return skip(blocked);
  const st = stat(path.join(root, FILES.lessons));
  if (!st) return add(LESSONS_TEXT);
  return st.isFile() ? there : skip('crew-lessons.md is not a regular file');
}

/** Git's local exclude file and the line that hides the lessons file, or null outside a git repository. */
function gitExclude(root) {
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--show-prefix', '--git-path', 'info/exclude'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const [prefix, file] = r.stdout.split('\n');
  // The prefix is set when the project is a subfolder of the repository; glob characters in it are escaped.
  return { file: path.resolve(root, file), line: prefix.replace(/[*?[\\]|^[#!]/g, '\\$&') + FILES.lessons };
}

/** Appends the line once; what is already in the file stays as it is. */
function exclude({ file, line }) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (old.split(/\r?\n/).includes(line)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}${line}\n`);
}

function preview(plan, body, git) {
  console.log('Preview only, nothing was written.\n');
  for (const [item, p] of Object.entries(plan)) {
    console.log(`- ${item} (${FILES[item]}): ${p.state}${p.note ? ` (${p.note})` : ''}`);
  }
  if (git && !plan.lessons.state.startsWith('skipped')) {
    console.log(`\nLessons stay on this machine: writing lessons also adds "${git.line}" to git's local exclude file (not .gitignore).`);
  }
  for (const [item, p] of Object.entries(plan)) if (p.text) process.stdout.write(`\n--- ${FILES[item]} ---\n${p.text}`);
  if (plan.context.state.startsWith('skipped')) process.stdout.write(`\n--- detected now, not written ---\n${body}`);
}

/** Writes the chosen items, prints one line for each and returns false when one failed. */
function write(root, chosen, plan, body, git) {
  if (chosen.has('claude-md') && plan['claude-md'].state === 'add') chosen.add('context');
  let ok = true;
  for (const [item, p] of Object.entries(plan)) {
    if (!chosen.has(item)) continue;
    let state = p.state;
    try {
      if (p.state === 'add') {
        const file = path.join(root, FILES[item]);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, p.text, { flag: p.refresh ? 'w' : 'wx' });
        state = p.refresh ? 'updated' : 'added';
      }
      if (item === 'lessons' && git && !state.startsWith('skipped')) exclude(git);
    } catch (e) {
      ok = false;
      state = `failed: ${e.code || e.message}`;
    }
    console.log(`- ${item} (${FILES[item]}): ${state}`);
  }
  if (chosen.has('context') && plan.context.state.startsWith('skipped')) process.stdout.write(`\n--- detected now, not written ---\n${body}`);
  return ok;
}

function fail(message) {
  console.error(`crew-setup: ${message}`);
  process.exit(1);
}

const [dir = '.', flag, list = '', ...rest] = process.argv.slice(2);
const chosen = new Set(list.split(',').map((s) => s.trim()).filter(Boolean));
if (flag !== undefined && (flag !== '--write' || rest.length || !chosen.size || [...chosen].some((i) => !Object.hasOwn(FILES, i)))) {
  fail(`usage: crew-setup.mjs <dir> [--write ${Object.keys(FILES).join(',')}]`);
}
const root = path.resolve(dir);
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) fail(`not a folder: ${root}`);

const body = render(detect(root));
const context = planContext(root, body);
const plan = { context, 'claude-md': planClaudeMd(root, context), lessons: planLessons(root) };
const git = gitExclude(root);
if (flag === undefined) preview(plan, body, git);
else if (!write(root, chosen, plan, body, git)) process.exitCode = 1;
console.log(`\n${GUARDS}`);
