// Test fixtures: a throwaway HOME with fake Claude Code transcripts (~/.claude/projects/...), so tests never read real data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
export const MONITOR = path.join(ROOT, 'monitor');

/** Fresh temp folder that is removed when the process exits. */
export function tempDir(prefix = 'crew-test-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Claude Code's folder name for a cwd (same rule as projectDirFor). */
export const dashed = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');

export function writeJsonl(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

/** Set a file's mtime to `minutes` ago (agents/sessions touched in the last 10 min count as running). */
export function age(file, minutes) {
  const t = new Date(Date.now() - minutes * 60_000);
  fs.utimesSync(file, t, t);
}

export const iso = (minAgo) => new Date(Date.now() - minAgo * 60_000).toISOString();
const usage = (ctx, out = 100) => ({ input_tokens: 10, cache_read_input_tokens: ctx - 10, cache_creation_input_tokens: 0, output_tokens: out });

/** Assistant row calling one tool. */
export const toolCall = (id, name, input, minAgo, ctx = 20_000, model = 'claude-sonnet-5-5') => ({
  type: 'assistant', timestamp: iso(minAgo),
  message: { model, usage: usage(ctx), stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] },
});
/** User row returning a tool result (content can be a string or parts). */
export const toolResult = (id, content, minAgo) => ({
  type: 'user', timestamp: iso(minAgo), message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
});
/** Assistant row that ends the turn with text. */
export const finalText = (text, minAgo, ctx = 20_000, model = 'claude-sonnet-5-5') => ({
  type: 'assistant', timestamp: iso(minAgo),
  message: { model, usage: usage(ctx), stop_reason: 'end_turn', content: [{ type: 'text', text }] },
});

/** One API reply written as one row per content part; every row repeats message.id and usage. */
export const split = (msgId, parts, minAgo, { ctx = 20_000, out = 100, stop = parts.some((p) => p.type === 'tool_use') ? 'tool_use' : 'end_turn' } = {}) =>
  parts.map((part) => ({
    type: 'assistant', timestamp: iso(minAgo),
    message: { id: msgId, model: 'claude-sonnet-5-5', usage: usage(ctx, out), stop_reason: stop, content: [part] },
  }));
export const textPart = (text) => ({ type: 'text', text });
export const toolPart = (id, name, input) => ({ type: 'tool_use', id, name, input });
/** Tool result with an explicit is_error flag (Claude Code sets it on Bash results). */
export const result = (id, content, isError, minAgo) => ({
  type: 'user', timestamp: iso(minAgo), message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
});
/** User row with plain text: the brief, or a message that resumes an agent. */
export const userText = (text, minAgo) => ({ type: 'user', timestamp: iso(minAgo), message: { content: text } });
/** Final report delivered through the SubagentHandback tool. */
export const handback = (id, message, minAgo) => toolCall(id, 'SubagentHandback', { message }, minAgo);
/** Parent-session row reporting how a background agent ended. */
export const killNotice = (taskId, toolUseId, minAgo, status = 'killed') => ({
  type: 'queue-operation', operation: 'enqueue', timestamp: iso(minAgo),
  content: `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n</task-notification>`,
});

/** Write one subagent transcript + meta under <projectDir>/<session>/subagents/. Returns the .jsonl path. */
export function writeAgent(projectDir, session, id, meta, rows, minutesAgo) {
  const file = path.join(projectDir, session, 'subagents', `agent-${id}.jsonl`);
  writeJsonl(file, rows);
  fs.writeFileSync(file.replace(/\.jsonl$/, '.meta.json'), JSON.stringify(meta));
  if (minutesAgo != null) age(file, minutesAgo);
  return file;
}

/** Write one main-session transcript <projectDir>/<session>.jsonl. Returns its path. */
export function writeSession(projectDir, session, { title, prompt, cwd, end = true, model = 'claude-opus-5-5' }, minutesAgo) {
  const file = path.join(projectDir, `${session}.jsonl`);
  const rows = [
    { type: 'ai-title', aiTitle: title },
    { type: 'last-prompt', lastPrompt: prompt },
    { type: 'user', cwd, timestamp: iso(minutesAgo + 2), message: { content: prompt } },
    end ? finalText('All done.', minutesAgo, 30_000, model) : toolCall('s1', 'Bash', { command: 'npm test' }, minutesAgo, 30_000, model),
  ];
  writeJsonl(file, rows);
  if (minutesAgo != null) age(file, minutesAgo);
  return file;
}

/** A free TCP port on 127.0.0.1. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = s.address(); s.close(() => resolve(port));
    });
  });
}
