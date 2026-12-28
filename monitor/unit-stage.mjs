// Where a unit stands on the board, from evidence only: the plan, its agent, crew-verify's records and crew-check's report.
// backlog -> ready -> doing -> test -> review -> done, or "need" when something is stuck.
import fs from 'node:fs';
import path from 'node:path';

const LIVE = ['running', 'quiet'];
const RUNNING_MAX_MS = 2 * 3600_000; // an older marker is a leftover, whoever has its pid now
const SCORE_KINDS = ['marketing', 'image', 'design']; // without Check lines these are judged by a reviewer's scores, not by tests

/** The marker crew-verify keeps beside the plan while a unit's checks run. */
export const runningFile = (dir, n) => path.join(dir, `.verify-U${n}.running`);

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** True while crew-verify is really running this unit's checks (its process lives). */
export function isTesting(dir, n, now = Date.now()) {
  try {
    const { pid, at } = JSON.parse(fs.readFileSync(runningFile(dir, n), 'utf8'));
    return Number.isInteger(pid) && pid > 0 && now - Date.parse(at) < RUNNING_MAX_MS && alive(pid);
  } catch { return false; }
}

/** Every unit's records in verify.json; none when it is missing or damaged (crew-verify itself reports damage). */
export function verifyRecords(dir) {
  try {
    const units = JSON.parse(fs.readFileSync(path.join(dir, 'verify.json'), 'utf8')).units;
    return units && typeof units === 'object' ? units : {};
  } catch { return {}; }
}

/** What failed, in one line: the first failing command, or the scores below 4. */
function failureOf(record) {
  if (record.kind === 'score') return Object.entries(record.scores || {}).filter(([, v]) => v < 4).map(([k, v]) => `${k}=${v}`).join(', ');
  const bad = (record.checks || []).find((c) => c.exit);
  return bad ? `${bad.cmd}: exit ${bad.exit}` : '';
}

/**
 * { col, state, why, waits, reviewId } of one unit. `state` (waiting, running, failed, passed) is set in test and review.
 * unit: from buildUnit; sheetUnit: its row and brief; open: numbers of units not completed yet.
 */
export function stageOf({ unit, sheetUnit, agent = null, records = [], testing = false, reviews = [], open = new Set() }) {
  const at = (col, state = null, more = {}) => ({ col, state, why: '', waits: [], reviewId: null, ...more });
  if (unit.state === 'blocked' || unit.state === 'stopped') return at('need');
  // Proof older than the builder's last word is about older work.
  const fresh = (time) => !agent?.lastAt || String(time) > String(agent.lastAt);
  const review = reviews.filter((r) => fresh(r.startedAt)).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))).at(-1) || null;
  const reviewId = review?.id || null;
  if (unit.state === 'verified' || unit.state === 'unproven') return at('done', null, { reviewId });
  if (LIVE.includes(unit.state)) return at('doing');
  if (testing) return at('test', 'running', { reviewId });
  const last = records.at(-1), record = last && fresh(last.at) ? last : null;
  // No agent has reported: the unit moves on only when there is a result for it.
  if (!agent && !record && !review) {
    if (unit.state === 'started') return at('doing');
    const waits = sheetUnit.depends.filter((d) => open.has(d));
    return waits.length ? at('backlog', null, { waits }) : at('ready');
  }
  if (unit.steps.some((s) => s.state === 'failed')) return at('need');
  const scored = record?.kind === 'score' || (!sheetUnit.checks.length && SCORE_KINDS.includes(sheetUnit.kind));
  const reviewing = review && LIVE.includes(review.status);
  if (record && !record.ok && !scored) return at('test', 'failed', { why: failureOf(record), reviewId });
  if (!record && !scored && !reviewing) return at('test', 'waiting', { reviewId });
  if (reviewing) return at('review', 'running', { reviewId });
  if (record && !record.ok) return at('review', 'failed', { why: failureOf(record), reviewId });
  // Files changed and tested again after a review: its verdict was about the older version.
  const verdict = record?.kind === 'checks' && review && String(review.startedAt) < String(record.at) ? null : review?.verdict;
  if (verdict === 'fail') return at('review', 'failed', { reviewId });
  return at('review', verdict === 'pass' || (scored && record?.ok) ? 'passed' : 'waiting', { reviewId });
}
