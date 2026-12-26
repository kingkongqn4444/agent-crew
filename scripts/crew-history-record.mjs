// What one closed unit teaches: which failures count, and against which agent.
import path from 'node:path';

const name = (agent) => String(agent ?? '').trim().toLowerCase().replace(/^crew\s*:\s*/, '');

/**
 * The failed commands of a check that count. A score round is normal revision, and a command that left the
 * brief was the brief's mistake: neither counts.
 */
function failures(record, unit) {
  if (record.ok === true || record.kind === 'score') return [];
  return (record.checks || []).filter((c) => c.exit !== 0 && (!unit.checks.length || unit.checks.includes(c.cmd))).map((c) => c.cmd);
}

export const wentWrongBy = (records, unit) => records.some((r) => failures(r, unit).length);

/** Counted failed checks and their commands, of one agent's verify records. */
function tally(records, unit) {
  const failed = records.map((r) => failures(r, unit)).filter((list) => list.length);
  return { failedChecks: failed.length, failedCommands: [...new Set(failed.flat().map((cmd) => cmd.slice(0, 200)))].slice(0, 5) };
}

/** The history record of a unit; `earlier` holds the failures of agents that had the unit before. */
export function historyRecord(root, planFile, unit, result, records) {
  const own = name(unit.agent);
  const by = (r) => name(r.agent ?? unit.agent); // old records carry no agent
  const earlier = [...new Set(records.map(by))].filter((agent) => agent !== own)
    .map((agent) => ({ agent, ...tally(records.filter((r) => by(r) === agent), unit) }))
    .filter((e) => e.failedChecks);
  return {
    v: 1, at: new Date().toISOString(), plan: path.relative(root, planFile).split(path.sep).join('/'),
    unit: unit.n, name: unit.name, kind: unit.kind, agent: unit.agent || null, result,
    ...tally(records.filter((r) => by(r) === own), unit), rounds: records.length,
    ...(earlier.length ? { earlier } : {}),
  };
}
