// Run report, the centre of the page: what is planned, who does it, what is ticked, what happens now, what failed.
// Step and unit states arrive derived from the server (agent-monitor-runs.mjs); this file only words and draws them.
// Loaded after monitor-side-panels.js; uses its `view` and monitor.js helpers (esc, $, role, live, clock, last).
const STEP_ICO = { todo: '○', doing: '▶', done: '✓', verified: '✓✓', failed: '✕' };
const UNIT_ICO = { waiting: '○', started: '▶', running: '▶', quiet: '…', stopped: '■', finished: '✓', unproven: '?', verified: '✓✓', blocked: '✕' };
let reportHtmlKey = '', pickKey = '';

/** Duration of a few seconds or many minutes, in words. */
const took = (ms) => (ms < 60_000 ? tr('secs', Math.max(0, Math.round(ms / 1000))) : tr('dur', Math.round(ms / 60_000)));
/** Last three parts of an absolute path (spaces allowed, commands with options or pipes are left alone). */
const short = (t) => (/^\/(?!.*( -|[;|&]))/.test(t || '') ? t.split('/').slice(-3).join('/') : t || '');
/** The same for paths inside a longer line. */
const shortPaths = (t) => String(t).replace(/(?:\/[^/\s]+){4,}/g, (p) => `…/${p.split('/').slice(-3).join('/')}`);
const kindOfTool = (name) => (/^(Read|NotebookRead)$/.test(name) ? 'read' : /^(Grep|Glob|ToolSearch)$/.test(name) ? 'search'
  : /Edit|Write/.test(name) ? 'edit' : /^(Agent|Task|SendMessage)$/.test(name) ? 'agent' : /^Web/.test(name) ? 'web' : /^(Bash|PowerShell)$/.test(name) ? 'command' : 'other');

/** One sentence on what a running or quiet agent is doing right now (plain text, not escaped). */
function nowText(a) {
  const p = a.pendingTool, prev = a.lastAction;
  if (a.status === 'quiet') return tr('now.quiet', took(a.quietMs), short(p?.target));
  if (!p) return tr('now.thinking');
  const same = prev && prev.target === p.target, kind = same ? prev.kind : kindOfTool(p.name);
  const what = kind !== 'test' && same && prev.label ? prev.label : short(p.target);
  const age = p.startAt ? Date.parse(last.now) - Date.parse(p.startAt) : 0;
  return `${tr('now.' + kind)}: ${what}${age >= 1000 ? ` (${took(age)})` : ''}`;
}

function stepRow(s) {
  return `<li class="s-${s.state}"><span class="s-ico">${STEP_ICO[s.state]}</span><span class="s-text">${esc(s.text)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</span>
    <span class="s-word">${tr('s.' + s.state)}</span></li>`;
}

function unitMeta(u) {
  const e = u.estimate;
  return [u.owns.length && `${tr('rr.owns')}: ${esc(u.owns.join(', '))}`,
    u.depends.length && esc(tr('rr.after', u.depends.map((d) => (typeof d === 'number' ? `U${d}` : d)).join(', '))),
    u.gate && u.state === 'verified' && `${tr('rr.gate')}: ${esc(u.gate)}`,
    e && u.state === 'waiting' && esc(tr('estimate', fmt(e.readTokens), e.toolCalls, e.n, tr('scope.' + e.scope)))].filter(Boolean).join(' · ');
}

/** No step was ever reported: show what the agent actually did instead of a progress figure. */
function activity(a) {
  return `<p class="u-note">${tr('rr.noMarks')}</p><ul class="u-activity">${(a.steps || []).slice(0, 4).map((s) => `<li><span>${clock(s.at)}</span>${esc(shortPaths(s.text))}</li>`).join('')}</ul>`;
}

function unitCard(u, agent) {
  const history = u.attempts.length > 1 ? u.attempts.map((t, i) => `<button class="try" data-open="${esc(t.id)}">${tr('rr.attempt', i + 1)}: ${tr('st.' + t.status)}</button>`).join('') : '';
  const notes = [u.notice && tr('rr.mismatch', u.notice.total, u.notice.expected), u.unreported && tr('rr.unreported', u.unreported),
    u.blocked && `${tr('rr.why')}: ${u.blocked}`].filter(Boolean);
  return `<article class="unit u-${u.state}">
    <div class="u-head"><b class="u-n">U${u.n}</b><span class="u-name">${esc(u.name)}</span><span class="chip">${esc(role(u.agent || agent?.agentType))}</span>
      <span class="u-state">${UNIT_ICO[u.state]} ${tr('u.' + u.state)}</span></div>
    ${agent && live(agent) ? `<p class="nowline">${esc(nowText(agent))}</p>` : ''}
    <ol class="u-steps">${u.steps.map((s, i) => stepRow(s.note === u.steps[i + 1]?.note ? { ...s, note: '' } : s)).join('')}</ol>
    ${notes.map((n) => `<p class="u-warn">⚠ ${esc(n)}</p>`).join('')}
    ${u.noMarks && agent ? activity(agent) : ''}
    <div class="u-meta">${unitMeta(u)}</div>
    ${u.agentId ? `<div class="u-foot">${history}<button class="try open" data-open="${esc(u.agentId)}">${tr('rr.open')}</button></div>` : ''}
  </article>`;
}

function preflightLine(p) {
  const text = p.state === 'ok' ? tr('pf.ok', p.warnings.length) : p.state === 'fail' ? tr('pf.fail', p.errors.length) : tr('pf.' + p.state);
  const list = p.state === 'stale' ? [] : [...p.errors, ...p.warnings];
  return `<div class="pf pf-${p.state}">${p.state === 'ok' ? '✓' : '⚠'} ${text}${list.length ? `<ul>${list.slice(0, 6).map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}</div>`;
}

function reportBody(st, run) {
  const byId = new Map(st.agents.map((a) => [a.id, a]));
  const inRun = new Set(run ? run.units.flatMap((u) => u.attempts.map((t) => t.id)) : []);
  const others = st.agents.filter((a) => live(a) && !inRun.has(a.id));
  const rest = others.length ? `<div class="others"><h4>${tr('rr.others')}</h4>${others.slice(0, 5).map((a) => `<p class="nowline" data-open="${esc(a.id)}"><b>${esc(a.description)}</b> ${esc(nowText(a))}</p>`).join('')}</div>` : '';
  if (!run) return `<p class="sub">${tr('rr.none')}</p>${rest}`;
  const c = run.counts;
  return `<div class="run-head"><h3>${esc(run.title)}</h3><span class="sub">${esc(run.project)} · ${esc(run.name)}</span></div>
    <p class="counter">${tr('rr.counter', c.said, c.steps, c.verified, c.units)}</p>${preflightLine(run.preflight)}
    <div class="units">${run.units.map((u) => unitCard(u, byId.get(u.agentId))).join('')}</div>${rest}`;
}

/** Picker and body are replaced only when their HTML changed, so an open dropdown survives a refresh. */
function renderReport(st) {
  const runs = st.runs || [], run = runs.find((r) => r.id === view.run) || runs.find((r) => r.id === st.runId) || runs[0];
  const options = runs.map((r) => `<option value="${r.id}">${esc(r.project)} · ${esc(r.title)}</option>`).join('');
  if (options !== pickKey) { pickKey = options; $('runPick').innerHTML = options; $('runPick').hidden = runs.length < 2; }
  if (run) $('runPick').value = run.id;
  const html = reportBody(st, run);
  if (html !== reportHtmlKey) { reportHtmlKey = html; $('runBody').innerHTML = html; }
}

$('runPick').addEventListener('change', (e) => { view.run = e.target.value; render(); });
