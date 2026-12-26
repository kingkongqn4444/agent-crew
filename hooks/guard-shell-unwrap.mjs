// Turn a command line into the programs it really starts: looks through quiet-run.sh, bash -c, timeout, env,
// sudo, xargs, find -exec, npx and friends, and follows `cd`.
import os from 'node:os';
import path from 'node:path';
import { UNKNOWN, readShell } from './guard-shell-words.mjs';

/** Programs that run the command after their own options: [options that take a value, words to skip after them]. */
const PREFIXES = {
  'quiet-run.sh': ['-n -g'], timeout: ['-s -k --signal --kill-after', 1], gtimeout: ['-s -k --signal --kill-after', 1],
  sudo: ['-u -g -h -p -C -T -D'], doas: ['-u -C'], nice: ['-n'], stdbuf: ['-i -o -e'], caffeinate: ['-t -w'], exec: ['-a'],
  nohup: [''], setsid: [''], time: [''], builtin: [''], command: [''], rtk: [''], dotenv: ['-e -f -p -c'], dotenvx: ['-e -f -p -c'],
};
const SHELLS = /^(bash|sh|zsh|dash|ksh)$/;
const RUNNERS = { npm: ['exec', 'x'], pnpm: ['exec', 'dlx'], yarn: ['exec', 'dlx'], bun: ['x'], bundle: ['exec'], poetry: ['run'], uv: ['run'] };
const FROM_ENV = new Set(['HOME', 'TMPDIR', 'CLAUDE_PROJECT_DIR', 'AGENT_CREW_TMP']);

/** What the guard knows while it reads: the folder, the variables and the functions defined so far. */
class ShellState {
  constructor(from) { Object.assign(this, from, { vars: new Map(from.vars), funcs: new Map(from.funcs) }); }
  copy() { return new ShellState(this); }
  isSet(name) { return name === 'PWD' || this.vars.has(name) || Boolean(process.env[name]); }
  lookup(name) {
    if (name === 'PWD') return [this.cwd ?? UNKNOWN];
    if (this.vars.has(name)) return this.vars.get(name);
    if (name === 'TMPDIR') return [os.tmpdir()];
    return [(FROM_ENV.has(name) && process.env[name]) || UNKNOWN];
  }
  /** What $(...) prints, for the few commands whose output is certain enough. */
  printed(cmd) {
    const [name, ...args] = cmd?.words ?? [];
    if (name === 'mktemp') return args.find((a) => a.includes('/')) ?? path.join(os.tmpdir(), 'mktemp');
    return (name === 'pwd' && this.cwd) || UNKNOWN;
  }
  /** $1, $2, ... and $@. */
  setArgs(args) {
    for (let n = 1; n <= 9; n++) { if (n > args.length) this.vars.delete(`${n}`); else this.vars.set(`${n}`, [args[n - 1]]); }
    this.vars.set('@', args).set('*', args);
  }
}

export const programName = (word = '') => (word.startsWith(UNKNOWN) ? '' : path.basename(word));

/** Where the program's own words start, past its options. */
export function skipOptions(args, withValue = '') {
  const takes = new Set(withValue.split(' '));
  let i = 0;
  while (i < args.length && args[i].startsWith('-') && args[i] !== '-') {
    if (args[i] === '--') return i + 1;
    i += takes.has(args[i]) ? 2 : 1;
  }
  return i;
}

/** What `find` would hand over: each start folder joined with the name it filters on. */
function findTargets(args) {
  const first = args.findIndex((a) => /^[-(!]/.test(a));
  const starts = first < 0 ? args : args.slice(0, first);
  const tests = first < 0 ? [] : args.slice(first);
  const names = tests.flatMap((a, i) => (/^-i?name$/.test(a) && !['!', '-not'].includes(tests[i - 1]) ? [tests[i + 1] ?? '*'] : []));
  const narrowed = tests.some((a, i) => /^-(i?path|i?regex|[mac]?newer|[mac](time|min)|empty|size)$/.test(a) && !['!', '-not'].includes(tests[i - 1]));
  const ends = names.length ? names : [narrowed ? 'matched-by-find' : ''];
  return (starts.length ? starts : ['.']).flatMap((s) => ends.map((e) => (e ? `${s}/${e}` : s)));
}

/** The words a pipe hands to xargs. */
function pipedWords(upstream) {
  const [first, ...args] = upstream?.words ?? [];
  const name = programName(first);
  if (name === 'find') return findTargets(args);
  if (['echo', 'printf', 'ls'].includes(name)) return args.filter((a) => !a.startsWith('-') && !a.includes('%'));
  return [UNKNOWN];
}

/** The text a command reads on stdin, when it is written in the command line itself. */
function stdinText({ stdin, upstream }) {
  if (stdin !== undefined) return stdin;
  const name = programName(upstream?.words[0]);
  if (name === 'cat') return upstream.stdin ?? null;
  return name === 'echo' || name === 'printf' ? upstream.words.slice(1).join(' ') : null;
}

/** Deleting a found folder's content is a recursive delete, with or without -r. */
const deepDelete = (words) => (programName(words[0]) === 'rm' ? [words[0], '-r', ...words.slice(1)] : words);

/** @returns {{ name, args, cwd, stdin, redirects }[]} every program the text starts, in order. cwd is null when unknown. */
export function programsIn(text, cwd) {
  const found = [];
  let calls = 0;

  const run = (cmd, state, depth) => {
    if (cmd.redirects.length) found.push({ name: '', args: [], cwd: state.cwd, stdin: null, redirects: cmd.redirects });
    if (cmd.words.length) visit(cmd.words, cmd, state, depth);
  };

  function visit(words, cmd, state, depth) {
    if (!words.length) return;
    const [first, ...args] = words;
    const name = programName(first);
    const go = (next) => visit(next, cmd, state, depth);
    const nested = (code) => readShell(code, state.copy(), run, depth + 1);

    if (state.funcs.has(first)) {
      if (++calls > 500) throw new Error('too many function calls');
      const inner = state.copy();
      inner.funcs.delete(first); // one that calls itself is read once
      inner.setArgs(args);
      readShell(state.funcs.get(first), inner, run, depth + 1);
      state.cwd = inner.cwd;
      for (const [key, values] of inner.vars) if (!/^[\d@*]$/.test(key)) state.vars.set(key, values);
      return;
    }
    if (name === 'shift') { state.setArgs((state.vars.get('@') ?? []).slice(Number(args[0]) || 1)); return; }
    if (name === 'set' && args[0] === '--') { state.setArgs(args.slice(1)); return; }
    if (name === 'cd' || name === 'pushd') {
      const to = args[skipOptions(args)] ?? process.env.HOME;
      const before = state.cwd;
      if (to === '-') state.cwd = state.before ?? null;
      else if (!to || to.includes(UNKNOWN) || (!path.isAbsolute(to) && !state.cwd)) state.cwd = null;
      else state.cwd = path.resolve(state.cwd ?? '/', to);
      state.before = before;
      return;
    }
    if (name === 'popd') { state.cwd = state.before ?? null; return; }
    if (name === 'eval') { nested(args.join(' ')); return; }
    if (name === 'trap') { nested(args[skipOptions(args)] ?? ''); return; }
    if (name === 'command' && /^-[vV]$/.test(args[0])) return;

    if (SHELLS.test(name)) {
      const code = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
      if (code >= 0) { nested(args[code + 1 + skipOptions(args.slice(code + 1), '-o')] ?? ''); return; }
      const at = skipOptions(args, '-o -O +o +O');
      if (args.slice(0, at).includes('-n')) return; // a syntax check runs nothing
      if (args[at] && args[at] !== '-' && !args.includes('-s')) go(args.slice(at));
      else nested(stdinText(cmd) ?? '');
      return;
    }
    if (name === 'env') {
      let at = skipOptions(args, '-u -C -S');
      while (/^\w+=/.test(args[at] ?? '')) at++;
      go(args.slice(at));
      return;
    }
    if (name === 'xargs') {
      const piped = pipedWords(cmd.upstream);
      const mark = args.map((a, i) => (a === '-I' || a === '-J' ? args[i + 1] : a.match(/^-I(.+)/)?.[1])).find(Boolean);
      const own = args.slice(skipOptions(args, '-I -J -n -P -L -d -s -E -a -R'));
      const next = mark ? own.flatMap((w) => (w.includes(mark) ? piped.map((p) => w.replaceAll(mark, p)) : [w])) : [...own, ...piped];
      go(programName(cmd.upstream?.words[0]) === 'find' ? deepDelete(next) : next);
      return;
    }
    if (Object.hasOwn(PREFIXES, name)) {
      const [withValue, more = 0] = PREFIXES[name];
      let at = skipOptions(args, withValue) + more;
      if (name === 'dotenvx' && args[at] === 'run') at += 1 + skipOptions(args.slice(at + 1), withValue);
      if (name === 'rtk' && /^(bypass|proxy|err|test|summary)$/.test(args[at])) at++;
      go(args.slice(at));
      return;
    }
    const at = skipOptions(args, '-C --prefix --filter -F -w --cwd -p --package');
    const runner = Object.hasOwn(RUNNERS, name) && RUNNERS[name].includes(args[at]);
    if (runner || name === 'npx' || name === 'bunx' || name === 'pnpx') {
      const rest = runner ? args.slice(at + 1) : args;
      const code = rest.findIndex((a) => a === '-c' || a === '--call');
      if (code >= 0) { nested(rest[code + 1] ?? ''); return; }
      const [tool = '', ...more] = rest.slice(skipOptions(rest, '-p --package'));
      go([tool.replace(/(?<=.)@[^/]*$/, ''), ...more]);
      return;
    }

    found.push({ name, args, cwd: state.cwd, stdin: stdinText(cmd), redirects: [] });
    if (name === 'find') {
      const targets = findTargets(args);
      if (args.includes('-delete')) go(['rm', '-r', ...targets]);
      args.forEach((a, i) => {
        if (!/^-(exec|ok)(dir)?$/.test(a)) return;
        const end = args.findIndex((w, j) => j > i && (w === ';' || w === '+'));
        const own = args.slice(i + 1, end < 0 ? undefined : end);
        go(deepDelete(own.flatMap((w) => (w.includes('{}') ? targets.map((t) => w.replaceAll('{}', t)) : [w]))));
      });
    }
  }

  readShell(text, new ShellState({ cwd }), run);
  return found;
}
