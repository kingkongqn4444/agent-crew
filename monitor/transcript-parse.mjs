// Pure parser for one agent transcript: rows (parsed JSONL) + meta in, structured data out. No file access.
import { scanToolResults } from './agent-monitor-waste.mjs';
import { describeTool, inputOf, kindOf, outcomeOf, targetOf, textOf } from './transcript-actions.mjs';
import { marksIn, progressTracker, stripTag, tagOf } from './transcript-progress.mjs';

const HANDBACK = 'SubagentHandback';

/** `Run: <abs path>/plan.md U<n>` on the brief's first line links an agent to a unit of a run; `Review: ...` links its reviewer. */
function refOf(brief, word) {
  const m = brief.trimStart().split('\n')[0].match(/^(Run|Review):\s+(\/.*plan\.md)\s+(U\d+)\b/);
  return m?.[1] === word ? { planPath: m[2], unit: m[3] } : null;
}

/** A reviewer's verdict lines (`Spec: PASS`, `Quality: FAIL`, `Score: a=4, b=3`): 'pass', 'fail', or null when it gave none. */
export function verdictOf(report) {
  const passes = [...(report || '').matchAll(/^[\s>*_-]*(?:Spec|Quality)[*_]*:[\s*_]*(PASS|FAIL)\b/gmi)].map((m) => m[1].toUpperCase() === 'PASS');
  const scores = (report || '').match(/^[\s>*_-]*Score[*_]*:(.*)$/mi)?.[1].match(/=\s*[1-5]\b/g) || [];
  const all = [...passes, ...scores.map((s) => Number(s.replace(/\D/g, '')) >= 4)];
  return all.length ? (all.every(Boolean) ? 'pass' : 'fail') : null;
}

const tokensIn = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);

export function parseTranscript(rows, meta = {}) {
  const messages = new Map(); // message.id -> one API reply (written as several rows, each repeating its usage)
  const calls = new Map(), toolNames = new Map(), acc = { bigResults: 0, worstLen: 0, worstTool: '', bigImages: 0 };
  let startedAt = null, lastAt = null, model = meta.model || '', brief = '', lastText = '', handedBack = null;
  let outTokens = 0, readTokens = 0, context = 0, peakContext = 0;
  let ended = false, reopened = false; // reopened: a new user message after the agent started, with no end since
  const steps = [], spawned = [];
  // A call still unanswered when the agent ended or got a new message will never be answered.
  const dropOpenCalls = () => { for (const c of calls.values()) if (!c.result) c.dead = true; };
  for (const row of rows) {
    if (!row) continue;
    if (row.timestamp) { startedAt ??= row.timestamp; lastAt = row.timestamp; }
    const msg = row.message;
    if (!msg) continue;
    if (row.type === 'user') {
      const parts = Array.isArray(msg.content) ? msg.content.filter(Boolean) : [];
      scanToolResults(parts, toolNames, acc);
      const results = parts.filter((p) => p.type === 'tool_result');
      for (const p of results) {
        const call = calls.get(p.tool_use_id);
        if (call) call.result = { at: row.timestamp || null, ...outcomeOf(p, call.name, call.input) };
      }
      if (results.length) continue;
      if (!messages.size) brief ||= textOf(msg.content);
      else { ended = false; reopened = true; handedBack = null; dropOpenCalls(); }
      continue;
    }
    if (row.type !== 'assistant') continue;
    const key = msg.id || row.uuid || row;
    let group = messages.get(key);
    if (!group) {
      messages.set(key, group = { texts: [], tools: [] });
      model = msg.model || model;
      const u = msg.usage || {};
      outTokens += u.output_tokens || 0;
      readTokens += tokensIn(u);
      context = tokensIn(u);
      peakContext = Math.max(peakContext, context);
    }
    const parts = Array.isArray(msg.content) ? msg.content.filter(Boolean) : [];
    const tools = parts.filter((c) => c.type === 'tool_use');
    for (const t of tools) {
      const call = { name: t.name, input: inputOf(t.input), at: row.timestamp || null, group, result: null };
      calls.set(t.id, call); toolNames.set(t.id, t.name); group.tools.push(call);
      steps.push({ at: row.timestamp, text: describeTool(t.name, call.input) });
      if (t.name === 'Agent' || t.name === 'Task') spawned.push(t.id);
      if (t.name === HANDBACK) { handedBack = String(t.input?.message ?? ''); group.texts.push({ text: handedBack, at: row.timestamp }); }
    }
    const text = parts.filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim();
    if (text) { lastText = text; for (const c of parts) if (c.type === 'text') group.texts.push({ text: c.text, at: row.timestamp }); }
    if (tools.length) ended = tools.some((t) => t.name === HANDBACK);
    else if (msg.stop_reason === 'end_turn' && !group.tools.length) ended = true;
    if (ended) { reopened = false; if (!tools.length) dropOpenCalls(); }
  }

  const latest = new Map(), actions = [], progress = progressTracker(); // latest: one mark per step, the newest wins
  const addMarks = (marks) => {
    // Work before the first signal led to that step; a first report covering several steps cannot say which.
    if (progress.step === null && new Set(marks.map((m) => m.n)).size === 1) for (const a of actions) a.step = marks[0].n;
    marks.forEach(addMark);
  };
  const addMark = (m) => {
    latest.set(`${m.n}/${m.total}`, m);
    progress.mark(m);
  };
  let pending = null;
  for (const group of messages.values()) {
    // Marks first: this reply's tools belong to the next step.
    for (const { text, at } of group.texts) addMarks(marksIn(text, at || null));
    pending = null;
    for (const c of group.tools) {
      if (c.name === HANDBACK) continue;
      const tag = tagOf(c.input.description);
      if (tag) progress.tag(tag);
      const action = {
        kind: kindOf(c.name, c.input), target: targetOf(c.input), label: stripTag(c.input.description).slice(0, 140), startAt: c.at,
        endAt: c.result?.at ?? null, ok: c.result?.ok ?? null, exitCode: c.result?.exitCode ?? null, step: progress.step,
      };
      if (!c.result && c.dead) action.abandoned = true; // will never be answered
      actions.push(action);
      if (!c.result && !c.dead) pending = { name: c.name, target: action.target, startAt: c.at };
    }
  }

  const finished = ended || Boolean(meta.finished && !reopened && !pending);
  const report = handedBack || (ended ? lastText : '') || null, reviewRef = refOf(brief, 'Review');
  return {
    startedAt, lastAt, model, outTokens, readTokens, context, peakContext, toolCalls: steps.length, steps, spawned,
    lastText, acc, marks: [...latest.values()], progress: progress.result(finished), actions, pendingTool: pending, brief, runRef: refOf(brief, 'Run'),
    reviewRef, verdict: reviewRef ? verdictOf(report) : null, report,
    finished,
  };
}
