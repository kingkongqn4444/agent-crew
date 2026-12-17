// Dashboard shell around the map: health pill, left nav (status filter + crew/session list), stat tiles,
// plan queue, finished list, selected-agent detail and recent-activity feed. Owns the shared view state and all clicks.
// Loaded after monitor.js; uses its helpers (esc, fmt, fam, $, MODELS, STATUS, sw, clock, chip, warnOf, span, stepPct, BOT).
const view = { status: 'all', session: null, mode: 'map', selected: null, more: new Set() };
const NAV = [['all', '◎'], ['running', '●'], ['stopped', '■'], ['finished', '✓'], ['warn', '⚠']]; // labels: tr('nav.*')
const matches = (a, s) => s === 'all' || (s === 'warn' ? a.warnings?.length > 0 : a.status === s);
const PREVIEW = 6;
const bar = (p, over) => `<div class="bar${over ? ' over' : ''}"><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`;
const moreBtn = (key, total) => (total > PREVIEW ? `<button class="more" data-more="${key}">${view.more.has(key) ? tr('less') : tr('more', total - PREVIEW)}</button>` : '');
const cut = (key, list) => (view.more.has(key) ? list : list.slice(0, PREVIEW));

function health(stopped) {
  const [cls, text] = !online ? ['bad', tr('h.bad')] : stopped ? ['warnh', tr('h.warn', stopped)] : ['ok', tr('h.ok')];
  $('health').className = 'health ' + cls; $('health').innerHTML = `<i></i>${text}`;
}

function renderNav(scoped) {
  $('nav').innerHTML = NAV.map(([k, ico]) => `<button class="nav n-${k}${view.status === k ? ' on' : ''}" data-status="${k}">
    <span class="ico">${ico}</span>${tr('nav.' + k)}<b>${scoped.filter((a) => matches(a, k)).length}</b></button>`).join('');
}

/** Crew list: sessions that called agents in the window, plus sessions working right now without agents. Running first. */
function crewRows(st, inWin) {
  const withAgents = new Set(inWin.map((a) => a.session));
  const byId = new Map((st.sessions || []).filter((s) => withAgents.has(s.id) || s.status === 'running').map((s) => [s.id, s]));
  inWin.forEach((a) => { if (!byId.has(a.session)) byId.set(a.session, { id: a.session, title: '', status: 'idle', project: a.project }); });
  return [...byId.values()].map((s) => {
    const mine = inWin.filter((a) => a.session === s.id);
    return { s, n: mine.length, run: mine.filter((a) => a.status === 'running').length,
      live: s.status === 'running' || mine.some((a) => a.status === 'running'), t: Math.max(Date.parse(s.lastAt) || 0, ...mine.map((a) => Date.parse(a.lastAt) || 0)) };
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

function renderTiles(st, scoped) {
  const n = (k) => scoped.filter((a) => a.status === k).length, done = n('finished');
  const p = scoped.length ? Math.round((done / scoped.length) * 100) : 0, read = scoped.reduce((t, a) => t + (a.readTokens || 0), 0);
  const tile = (cls, ic, k, v) => `<div class="tile ${cls}"><span class="ic">${ic}</span><div><div class="k">${k}</div><div class="v">${v}</div></div></div>`;
  const ring = `<svg class="ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18"/><circle class="on" cx="22" cy="22" r="18" stroke-dasharray="${(p / 100) * 113.1} 113.1"/></svg>`;
  const acc = st.usage?.account || {}, ub = (k, v) => `<div class="ub"><span>${k}</span>${bar(v ?? 0, v >= 80)}<b>${pct(v)}</b></div>`;
  $('tiles').innerHTML = tile('all', '▷', tr('totalAgents'), scoped.length) + tile('run', '▶', tr('nav.running'), n('running'))
    + tile('stop', '■', tr('nav.stopped'), n('stopped')) + tile('done', '✓', tr('nav.finished'), done)
    + `<div class="tile prog">${ring}<div><div class="k">${tr('progress', p)}</div><div class="v">${fmt(read)} <small>${tr('readSmall')}</small></div></div></div>`
    + `<div class="tile usage"><div class="k">${tr('acctLimit')}</div>${ub(tr('h5'), acc.five)}${ub(tr('week'), acc.week)}</div>`;
}

function renderQueue(st) {
  const ORDER = { 'in-progress': 0, blocked: 1, pending: 2 }, ICO = { 'in-progress': '▶', blocked: '⛔', pending: '◷' };
  const open_ = (st.phases || []).filter((p) => p.status !== 'completed').sort((x, y) => ORDER[x.status] - ORDER[y.status] || x.n - y.n);
  $('planName').textContent = st.plan ? `(${tr('nItems', open_.length)}) · ${st.plan.replace(/\/plan\.md$/, '')}` : '';
  $('queue').innerHTML = open_.length ? `<div class="qlist">${cut('queue', open_).map((p) => `<div class="qrow ${p.status}"><span class="qi">${ICO[p.status]}</span>
      <span class="pn">P${p.n}</span><span class="t">${esc(p.name)}</span><span class="m">${tr('q.' + p.status)}</span></div>`).join('')}</div>${moreBtn('queue', open_.length)}`
    : `<p class="sub">${tr(st.plan ? 'planDone' : 'noPlan')}</p>`;
}

function renderDone(scoped) {
  const done = scoped.filter((a) => a.status === 'finished').sort((x, y) => String(y.lastAt).localeCompare(String(x.lastAt)));
  $('doneSum').textContent = `(${tr('nTasks', done.length)})`;
  $('done').innerHTML = done.length ? `<div class="qlist">${cut('done', done).map((a) => `<div class="qrow pick${view.selected === a.id ? ' sel' : ''}" data-pick="${a.id}" title="${esc(a.description)}">
      <span class="qi ok">✓</span>${chip(a)}<span class="t">${esc(a.description)}${warnOf(a)}</span><span class="m">${tr('steps', a.toolCalls)} · ${clock(a.lastAt)}</span></div>`).join('')}</div>${moreBtn('done', done.length)}`
    : `<p class="sub">${tr('noDone')}</p>`;
}

function renderDetail(scoped) {
  const a = scoped.find((x) => x.id === view.selected) || scoped.find((x) => x.status === 'running') || scoped[0];
  if (!a) { $('detail').innerHTML = `<p class="sub">${tr('pickTask')}</p>`; return; }
  const f = fam(a.model), run = a.status === 'running', p = stepPct(a), ctx = Math.min(100, a.context / 2000);
  $('detail').innerHTML = `<div class="dt-title">${esc(a.description)}</div>
    <div class="dt-row" style="--c:${MODELS[f]}">${chip(a)}<span class="m">${sw(f)}${esc((a.model || '').replace('claude-', ''))}</span>${badge(a.status)}</div>
    <div class="dt-prog">${bar(p, p > 100)}<b>${p}%</b></div>
    <dl class="facts2"><dt>${tr('Steps')}</dt><dd>${a.toolCalls} / ${STEP_BUDGET}</dd><dt>${tr('Tokens')}</dt><dd>${tr('rw', fmt(a.readTokens || 0), fmt(a.outTokens))}</dd>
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
    if (a.status !== 'running' && a.lastAt) ev.push({ t: a.lastAt, cls: a.status, ico: a.status === 'finished' ? '✓' : '■', what: tr(a.status === 'finished' ? 'ev.done' : 'ev.stop'), a });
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
  renderNav(scoped); renderCrews(st, inWin, t0); renderTiles(st, scoped); renderQueue(st); renderDone(scoped); renderDetail(shown.length ? shown : scoped); renderFeed(scoped);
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
