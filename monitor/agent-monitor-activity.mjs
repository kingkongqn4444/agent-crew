// The `activity` block of /api/state for the ops page: one cell per tool call (newest ones) and counts over time.
// Pure: agents with their parsed actions in, plain data out. No targets, commands or labels leave through here.
const MAX_CELLS = 1200;
const STEP_MS = 120_000;

/** 0 running, 1 ok, 2 failed, 3 unknown. An unanswered call is only running while its agent is live. */
function stateCode(action, live) {
  if (!action.endAt) return live && !action.abandoned ? 0 : 3;
  return action.ok === true ? 1 : action.ok === false ? 2 : 3;
}

export function buildActivity(agentsWithActions, { now, hours }) {
  const cutoff = now - hours * 3600_000, all = [], buckets = {};
  for (const a of agentsWithActions) {
    const live = a.status === 'running' || a.status === 'quiet';
    for (const action of a.actions) {
      const start = Date.parse(action.startAt);
      if (!(start >= cutoff)) continue; // also drops a missing or unreadable start
      all.push({ id: a.id, start, state: stateCode(action, live), kind: action.kind });
      const counts = (buckets[a.session] ??= {}), key = Math.floor(start / STEP_MS);
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  const agents = [], index = new Map();
  const cells = all.sort((x, y) => x.start - y.start).slice(-MAX_CELLS).map((c) => {
    if (!index.has(c.id)) index.set(c.id, agents.push(c.id) - 1);
    return [index.get(c.id), c.start, c.state, c.kind];
  });
  return { cells, agents, step: STEP_MS, buckets };
}
