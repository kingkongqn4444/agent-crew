// Dashboard shell around the map: health pill, left crew/session list, selected-agent detail
// and recent-activity feed. Owns the shared view state and all clicks.
// Loaded after monitor.js; uses its helpers (esc, fmt, fam, $, MODELS, STATUS, sw, clock, chip, span, stepPct, BOT).
const view = { status: 'all', session: null, mode: 'map', selected: null, more: new Set() };
const matches = (a, s) => s === 'all' || (s === 'warn' ? a.warnings?.length > 0 : a.status === s);
const bar = (p, over) => `<div class="bar${over ? ' over' : ''}"><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`;
function health(stopped) {
  const [cls, text] = !online ? ['bad', tr('h.bad')] : stopped ? ['warnh', tr('h.warn', stopped)] : ['ok', tr('h.ok')];
  $('health').className = 'health ' + cls; $('health').innerHTML = `<i></i>${text}`;
}

/** Crew list: sessions that called agents in the window, plus sessions working right now without agents. Running first. */
function crewRows(st, inWin) {
  const withAgents = new Set(inWin.map((a) => a.session));
  const byId = new Map((st.sessions || []).filter((s) => withAgents.has(s.id) || s.status === 'running').map((s) => [s.id, s]));
  inWin.forEach((a) => { if (!byId.has(a.session)) byId.set(a.session, { id: a.session, title: '', status: 'idle', project: a.project }); });
  return [...byId.values()].map((s) => {
    const mine = inWin.filter((a) => a.session === s.id);
    return { s, n: mine.length, run: mine.filter((a) => a.status === 'running').length,
      live: s.status === 'running' || mine.some(live), t: Math.max(Date.parse(s.lastAt) || 0, ...mine.map((a) => Date.parse(a.lastAt) || 0)) };
  }).sort((x, y) => y.live - x.live || y.t - x.t);
}

function renderCrews(st, inWin, t0) {
  const rows = crewRows(st, inWin), groups = new Map();
  rows.forEach((r) => { const k = r.s.project || '?'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const crew = ({ s, n, run }) => {
    const [cls, label] = sessStatus(s.status);
    return `<button class="crew${view.session === s.id ? ' on' : ''}" data-session="${s.id}" title="${esc(s.title)}">${BOT}
      <span><b>${esc(s.title || tr('session', s.id.slice(0, 8)))}</b><small><span class="badge ${cls}">${label}</span> · ${n ? tr('crewCount', run, n) : tr('noAgentYet')}</small></span></button>`;
  };
  $('crews').innerHTML = `<button class="crew all${view.session ? '' : ' on'}" data-session="">${BOT}<span><b>${tr('allSessions')}</b><small>${tr('sessProj', rows.length, groups.size)}</small></span></button>`
    + [...groups].map(([proj, list]) => `<div class="proj">${esc(proj)} <span>${list.length}</span></div>${list.map(crew).join('')}`).join('');
}

function renderDetail(scoped) {
  const a = scoped.find((x) => x.id === view.selected) || scoped.find(live) || scoped[0];
  if (!a) { $('detail').innerHTML = `<p class="sub">${tr('pickTask')}</p>`; return; }
  const f = fam(a.model), run = live(a), p = stepPct(a), ctx = Math.min(100, a.context / 2000);
  $('detail').innerHTML = `<div class="dt-title">${esc(a.description)}</div>
    <div class="dt-row" style="--c:${MODELS[f]}">${chip(a)}<span class="m">${sw(f)}${esc((a.model || '').replace('claude-', ''))}</span>${badge(a.status)}</div>
    <div class="dt-prog">${bar(p, p > 100)}<b>${tr('calls', a.toolCalls, STEP_BUDGET)}</b></div>
    <dl class="facts2"><dt>${tr('Tokens')}</dt><dd>${tr('rw', fmt(a.readTokens || 0), fmt(a.outTokens))}</dd>
      <dt>${tr('Ctx')}</dt><dd>${fmt(a.context)} / 200K ${bar(ctx, ctx >= 60)}</dd>
      <dt>${tr('started')}</dt><dd>${clock(a.startedAt)}</dd><dt>${tr(run ? 'ranFor' : 'ended')}</dt><dd>${run ? span(a.startedAt) : `${clock(a.lastAt)} (${span(a.startedAt, a.lastAt)})`}</dd></dl>
    ${a.warnings?.length ? `<div class="dr-warn">${a.warnings.map((w) => `<div>⚠ ${esc(wt(w))}</div>`).join('')}</div>` : ''}
    ${a.steps?.length ? `<ol class="dt-steps">${a.steps.slice(0, 5).map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol>` : ''}
    <button class="wide" data-open="${a.id}">${tr('fullReport')}</button>`;
}

function renderFeed(scoped) {
  const ev = [];
  scoped.forEach((a) => {
    if (a.startedAt) ev.push({ t: a.startedAt, cls: 'start', ico: '▶', what: tr('ev.start'), a });
    if (!live(a) && a.lastAt) ev.push({ t: a.lastAt, cls: a.status, ico: a.status === 'finished' ? '✓' : '■', what: tr(a.status === 'finished' ? 'ev.done' : 'ev.stop'), a });
  });
  ev.sort((x, y) => String(y.t).localeCompare(String(x.t)));
  $('feed').innerHTML = ev.slice(0, 7).map((e) => `<div class="ev ${e.cls}" data-pick="${e.a.id}"><span class="tm">${clock(e.t)}</span><span class="eic">${e.ico}</span>
    <span><b>${e.what}</b><small>${esc(e.a.description)}</small></span></div>`).join('') || `<p class="sub">${tr('noActivity')}</p>`;
}

/** Render the shell; returns the agents in the chosen session (scoped) and those also matching the status filter (shown). */
function renderShell(st, inWin, t0) {
  if (view.session && !inWin.some((a) => a.session === view.session) && !(st.sessions || []).some((x) => x.id === view.session)) view.session = null;
  const scoped = view.session ? inWin.filter((a) => a.session === view.session) : inWin, shown = scoped.filter((a) => matches(a, view.status));
  health(inWin.filter((a) => a.status === 'stopped').length);
  renderCrews(st, inWin, t0); renderDetail(shown.length ? shown : scoped); renderFeed(scoped);
  return { scoped, shown };
}

document.addEventListener('click', (e) => {
  const q = (sel) => e.target.closest(sel);
  let el;
  if ((el = q('[data-open]'))) return openReport(el.dataset.open);
  if ((el = q('[data-pick]'))) { view.selected = el.dataset.pick; return render(); }
  if ((el = q('[data-status]'))) { view.status = el.dataset.status; return render(); }
  if ((el = q('[data-session]'))) { view.session = el.dataset.session || null; return render(); }
  if ((el = q('[data-mode]'))) { view.mode = el.dataset.mode; return render(); }
  if ((el = q('[data-more]'))) { const k = el.dataset.more; view.more.has(k) ? view.more.delete(k) : view.more.add(k); return render(); }
  if ((el = q('[data-toggle]'))) { toggleLane(el.dataset.toggle); return render(); }
  if (q('#toLog')) $('log').scrollIntoView({ behavior: 'smooth' });
});
