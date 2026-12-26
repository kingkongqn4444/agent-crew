// Step progress as the agent itself states it. Two cheap signals, both inside messages the agent writes anyway:
//   "[3/5] Run tests" at the start of a tool description: working on step 3, every earlier step is finished
//   "STEP 3/5 done: ..." / "STEP 1-2,4/5 failed: ..." on its own line in a message or the final report
const TAG = /^\s*\[(\d+)\/(\d+)\]\s*/;
const MARK = /^[-*># \t`]{0,12}STEPS? ([\d, –-]{0,200}\d)\/(\d+) (done|failed)\b[:*`]*[ \t]*(.*)$/gm;
const MAX_STEPS = 50;

/** { n, total } from a tool description, or null. */
export function tagOf(description) {
  const m = String(description ?? '').match(TAG);
  const tag = m && { n: Number(m[1]), total: Number(m[2]) };
  return tag && tag.n >= 1 && tag.n <= tag.total && tag.total <= MAX_STEPS ? tag : null;
}
export const stripTag = (description) => String(description ?? '').replace(TAG, '');

/** "1-3,5" -> [1, 2, 3, 5]; numbers outside 1..total are dropped. */
function numbers(spec, total) {
  const out = new Set();
  for (const part of spec.split(',')) {
    const [a, b = a] = part.split(/[–-]/).map(Number);
    for (let n = Math.max(1, a); n <= Math.min(b, total); n++) out.add(n);
  }
  return [...out];
}

/** Every STEP line in `text`, one entry per step number. */
export function marksIn(text, at) {
  return [...String(text ?? '').matchAll(MARK)].flatMap(([, spec, m, state, note]) => {
    const total = Number(m);
    return total > MAX_STEPS ? [] : numbers(spec, total).map((n) => ({ n, total, ok: state === 'done', text: note.trim(), at }));
  });
}

/** Follows tags and marks in order. `step` is the current step, `result()` the state of each step. */
export function progressTracker() {
  let total = 0, states = [], step = null;
  const use = (m) => { if (m !== total) { total = m; states = Array(m).fill('todo'); } };
  const leave = () => { states = states.map((s) => (s === 'doing' ? 'todo' : s)); };
  return {
    get step() { return step; },
    tag({ n, total: m }) {
      use(m); leave();
      for (let i = 0; i < n - 1; i++) if (states[i] !== 'failed') states[i] = 'done';
      states[n - 1] = 'doing';
      step = n;
    },
    mark({ n, total: m, ok }) {
      use(m);
      states[n - 1] = ok ? 'done' : 'failed';
      step = Math.min(n + 1, m);
    },
    /** null without any signal: progress is never invented. A finished agent has no "doing" step left. */
    result(finished) {
      if (!total) return null;
      if (finished) leave();
      else if (!states.includes('doing') && states.includes('todo')) states[states.indexOf('todo')] = 'doing';
      return { total, states: [...states] };
    },
  };
}
