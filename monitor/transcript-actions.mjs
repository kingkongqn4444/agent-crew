// Turns single transcript pieces into readable data: what a tool call did, and how it ended.
import { stripTag } from './transcript-progress.mjs';

const KINDS = {
  Read: 'read', NotebookRead: 'read', Grep: 'search', Glob: 'search', ToolSearch: 'search',
  Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Agent: 'agent', Task: 'agent', SendMessage: 'agent',
  WebFetch: 'web', WebSearch: 'web', Bash: 'command', PowerShell: 'command',
};
// A known test runner in command position (start, after ; && | (, after a `--` wrapper, npx, python -m ...), not as an argument.
const TEST_RUN = /(?:^|[;&|(\n]|\s--\s|\b(?:npx|rtk|exec|python3? -m|timeout \S+)\s)\s*(?:\w+=\S*\s+)*(?:\S*\/)?(?:(?:npm|pnpm|yarn)\s+(?:run\s+)?test(?![\w-])|node\s+(?:-\S+\s+)*--test\b|(?:vitest|jest|pytest)(?![\w.-])|(?:cargo|go|flutter)\s+test\b)/;

const HEAD_CHARS = 4096; // only the head of a command is tested: heredocs can be huge
// Quoted text is data, not a command (an unclosed quote swallows the rest); an escaped character is never an operator.
const QUOTED = /\\[\s\S]|'[^']*'|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|["'][\s\S]*$/g;
const BARE_AMP = /(?<![&>|<])&(?![&>])/; // `cmd &`: sent to the background, so its exit code is not the result

const str = (v) => (typeof v === 'string' ? v : '');
export const inputOf = (input) => (input && typeof input === 'object' && !Array.isArray(input) ? input : {});

/**
 * The test run in a command, or null. `wrapped`: behind `--`, so a wrapper reports its exit code.
 * `beside`: something else is wrapped and the test is not, so wrapper exit codes are not about it.
 */
function testRun(command) {
  const bare = str(command).replace(QUOTED, '_').trimEnd();
  const match = bare.slice(0, HEAD_CHARS).match(TEST_RUN);
  if (!match) return null;
  const end = match.index + match[0].length, rest = bare.slice(end);
  const wrapped = /\s--\s/.test(bare.slice(0, end).split(/[;&|\n]/).pop());
  return {
    wrapped, beside: !wrapped && /\s--\s/.test(bare),
    hidden: /[|;\n]\s*\S/.test(rest) || BARE_AMP.test(rest),
  };
}

const oneLine = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const firstString = (input) => Object.values(input).find((v) => typeof v === 'string') || '';

/** One line describing what a tool call did, e.g. "Bash: Run tests" or "Edit: src/x.ts". */
export function describeTool(name, raw) {
  const input = inputOf(raw);
  const pick = stripTag(input.description) || input.file_path || input.path || input.pattern || input.command || input.prompt
    || input.query || input.url || input.to || firstString(input);
  return `${name}: ${String(pick).replace(/\s+/g, ' ').slice(0, 140)}`;
}

export function kindOf(name, input) {
  const kind = KINDS[name] || 'other';
  return kind === 'command' && testRun(inputOf(input).command) ? 'test' : kind;
}

/** The thing acted on: file, command, pattern, url. For agents the short description. */
export function targetOf(raw) {
  const input = inputOf(raw);
  return oneLine(input.file_path || input.notebook_path || input.command || input.pattern || input.url || input.query
    || input.description || input.path || input.to || firstString(input), 200);
}

export const textOf = (c) => (typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((p) => (p?.type === 'text' ? p.text || '' : '')).join('') : '');

/**
 * { ok, exitCode } of a tool result; null means the transcript does not say. `npm test | tail`, `npm test; ls` and
 * `npm test &` exit with another command's code, so success then says nothing about the tests.
 */
export function outcomeOf(part, name, raw) {
  const input = inputOf(raw), text = textOf(part.content), run = testRun(input.command);
  // quiet-run.sh prints the real exit code, which beats is_error. One failed wrapper fails the call.
  const exits = name === 'Bash' || name === 'PowerShell' ? [...text.matchAll(/^\[exit (\d+)\] full log:/gm)].map((m) => Number(m[1])) : [];
  const failed = exits.find((code) => code !== 0);
  if (failed !== undefined) return { ok: false, exitCode: failed };
  // All 0 but the call failed and it was not a test: another part of the command broke, handled below as an error.
  if (exits.length && (run || part.is_error !== true)) {
    // All 0 proves the wrapped commands only: with an error or a hidden exit, a test beside them stays unknown.
    const unproven = Boolean(run?.beside && (part.is_error === true || run.hidden));
    return { ok: unproven ? null : true, exitCode: unproven ? null : 0 };
  }
  if (part.is_error === true) {
    const code = text.match(/^Exit code (\d+)/);
    return { ok: false, exitCode: code ? Number(code[1]) : null };
  }
  // An absent is_error means no error. A background call has only started, so its outcome is unknown.
  const started = input.run_in_background || text.startsWith('Command running in background');
  return { ok: started || run?.hidden ? null : true, exitCode: null };
}
