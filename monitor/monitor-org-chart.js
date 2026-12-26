// "Task map": the focused main session as a glowing hub, with curved SVG wires down to its agent
// cards (running first, then stopped, then newest finished; at most MAP_MAX). "List" mode hands off to renderLanes().
// Loaded after monitor-side-panels.js; uses its `view` and monitor.js helpers (esc, fmt, fam, $, MODELS, STATUS, sw, chip, warnOf, span, stepPct, BOT).
const MAP_MAX = 6;
const RANK = { running: 0, quiet: 1, stopped: 2, finished: 3 };
let orgKey = '';

/** Session to draw: the one picked in the crew list, else the one with the newest running agent, else the newest. */
function focusSession(list) {
  if (view.session) return view.session;
  return (list.find(live) || list[0])?.session || null;
}

function hubNode(s, all, u) {
  const [cls, label] = sessStatus(s.status), f = fam(s.model);
  const done = all.filter((a) => a.status === 'finished').length, p = all.length ? Math.round((done / all.length) * 100) : 0;
  return `<div class="hub ${s.status}" data-open="${s.id}" title="${tr('sessReport')}">
    <div class="hub-top">${BOT}<div><div class="hub-title">${esc(s.title || tr('session', s.id.slice(0, 8)))}</div>
      <div class="hub-meta"><span class="proj-tag">${esc(s.project || '')}</span><span class="badge ${cls}">${label}</span><span>${sw(f)}${esc((s.model || '').replace('claude-', ''))}</span><span>${orgUsage(u, s.id)}</span></div></div></div>
    <div class="hub-prog">${bar(p)}<span>${tr('hubProg', done, all.length, p)}</span></div></div>`;
}

function mapCard(a) {
  const f = fam(a.model), p = stepPct(a), st = STATUS[a.status] || STATUS.stopped;
  return `<div class="mcard ${a.status}${view.selected === a.id ? ' sel' : ''}" data-pick="${a.id}" style="--c:${MODELS[f]}" title="${esc(a.description)}">
    <div class="top">${chip(a)}<span class="m">${sw(f)}${live(a) ? span(a.startedAt) : span(a.startedAt, a.lastAt)}</span></div>
    <div class="odesc">${esc(a.description)}</div>
    <div class="m"><span class="st">${st[0]}</span> ${tr('uses', a.toolCalls)}</div><div class="m">⛁ ${tr('readN', fmt(a.readTokens || 0))}${warnOf(a)}</div>
    <div class="sbar">${bar(p, p > 100)}<span>${tr('calls', a.toolCalls, STEP_BUDGET)}</span></div></div>`;
}

/** Curved wires from the hub's bottom to each card's top; running wires flow, stopped ones are amber. */
function drawMapWires(box) {
  const svg = box.querySelector('svg.mwires'), base = box.getBoundingClientRect(), h = box.querySelector('.hub').getBoundingClientRect();
  const x0 = h.left - base.left + h.width / 2, y0 = h.bottom - base.top;
  let d = '';
  box.querySelectorAll('.mcard').forEach((c) => {
    const r = c.getBoundingClientRect(), x1 = r.left - base.left + r.width / 2, y1 = r.top - base.top, my = (y0 + y1) / 2;
    const cls = c.classList.contains('running') ? 'running' : c.classList.contains('quiet') ? 'quiet' : c.classList.contains('stopped') ? 'stopped' : 'finished';
    d += `<path class="mw ${cls}" d="M${x0} ${y0} C${x0} ${my} ${x1} ${my} ${x1} ${y1}"/><circle class="dot ${cls}" cx="${x1}" cy="${y1}" r="4"/>`;
  });
  svg.setAttribute('width', box.clientWidth); svg.setAttribute('height', box.clientHeight);
  svg.innerHTML = d + `<circle class="dot hubdot" cx="${x0}" cy="${y0}" r="5"/>`;
}

function mapHtml(st, shown, scoped) {
  const id = focusSession(shown.length ? shown : scoped);
  if (!id) return `<p class="sub">${tr('noAgentsWin')}</p>`;
  const s = (st.sessions || []).find((x) => x.id === id) || { id, title: '', status: 'idle', model: '' };
  const mine = shown.filter((a) => a.session === id)
    .sort((x, y) => RANK[x.status] - RANK[y.status] || String(y.lastAt).localeCompare(String(x.lastAt)));
  const live = mine.filter((a) => a.status !== 'finished'), cards = (live.length ? live : mine).slice(0, MAP_MAX), rest = mine.length - cards.length;
  $('orgSum').textContent = tr('orgSum', mine.length, !!view.session);
  return `<div class="map"><svg class="mwires"></svg>${hubNode(s, scoped.filter((a) => a.session === id), st.usage)}
    <div class="mcards" style="--n:${Math.max(1, cards.length)}">${cards.map(mapCard).join('') || `<p class="sub">${tr(scoped.some((a) => a.session === id) ? 'noMatch' : 'noSubAgents')}</p>`}</div>
    ${rest > 0 ? `<button class="more" data-mode="list">${tr('moreTasks', rest)}</button>` : ''}</div>`;
}

function renderOrg(st, shown, scoped) {
  document.querySelectorAll('#mode [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === view.mode));
  if (view.mode === 'list') $('orgSum').textContent = tr('nAgents', shown.length);
  const html = view.mode === 'list' ? renderLanes(st, shown) : mapHtml(st, shown, scoped);
  if (html === orgKey) return; // nothing changed: keep DOM, scroll and animations untouched
  orgKey = html; $('org').innerHTML = html;
  const m = $('org').querySelector('.map'); if (m) drawMapWires(m);
}

let rsz; window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { const m = $('org').querySelector('.map'); if (m) drawMapWires(m); }, 120); });
