// "List" mode of the task map: one block per main session, agents grouped into lanes by state
// (running cards -> stopped rows -> finished rows, newest first). Sub-agents nest under their parent.
// Loaded after monitor-side-panels.js; uses its `view` plus monitor.js helpers (esc, fmt, fam, MODELS, STATUS, sw, clock, chip, warnOf, span).
const DONE_PREVIEW = 8; // finished agents shown before "show more"
const openOver = new Map(); // session id -> user's expand/collapse choice, kept across refreshes
const toggleLane = (id) => openOver.set(id, !document.querySelector(`.tblock[data-sid="${id}"] .lanes`));

/** Short usage text for a session, e.g. "≈5h 3.2% · week 1.1%". */
function orgUsage(u, id) {
  if (!u?.ready) return '';
  const s = u.bySession?.[id] || {};
  return u.account?.five == null ? `${pct(s.fiveShare * 100)} 5h · ${pct(s.weekShare * 100)} ${tr('wk')}` : `≈5h ${pct(s.five)} · ${tr('wk')} ${pct(s.week)}`;
}

/** Children of an agent as small indented lines (recursive). */
function kidLines(a, kids) {
  const ch = (kids.get(a.id) || []).slice().sort(byStart);
  if (!ch.length) return '';
  return `<div class="kmini">${ch.map((c) => `<div class="kline ${c.status}" data-pick="${c.id}" style="--c:${MODELS[fam(c.model)]}" title="${esc(c.description)}">
    <span class="ico">${(STATUS[c.status] || STATUS.stopped)[0]}</span>${chip(c)}<span class="t">${esc(c.description)}</span>
    <span class="m">${tr('uses', c.toolCalls)}</span></div>${kidLines(c, kids)}`).join('')}</div>`;
}

/** Big card for a running agent: what it is doing, for how long, how heavy. */
function runCard(a, kids) {
  return `<div class="ocard ${a.status === 'quiet' ? 'quiet' : 'running'}${view.selected === a.id ? ' sel' : ''}" data-pick="${a.id}" style="--c:${MODELS[fam(a.model)]}" title="${esc(a.description)}">
    <div class="top">${chip(a)}<span class="m">${sw(fam(a.model))}${span(a.startedAt)}</span></div>
    <div class="odesc">${esc(a.description)}</div>
    <div class="nowline">${live(a) ? esc(nowText(a)) : ''}</div>
    <div class="m">${STATUS[a.status][0]} ${tr('st.' + a.status)} · ${tr('uses', a.toolCalls)} · ${tr('readN', fmt(a.readTokens || 0))}${warnOf(a)}</div>${kidLines(a, kids)}</div>`;
}

/** One compact line for a finished or stopped agent. */
function row(a, kids) {
  const st = STATUS[a.status] || STATUS.stopped;
  return `<div class="owrap"><div class="orow ${a.status}${view.selected === a.id ? ' sel' : ''}" data-pick="${a.id}" style="--c:${MODELS[fam(a.model)]}" title="${esc(a.description)}">
    <span class="ico">${st[0]}</span>${chip(a)}<span class="t">${esc(a.description)}${warnOf(a)}</span>
    <span class="m">${tr('uses', a.toolCalls)} · ${fmt(a.readTokens || 0)} · ${span(a.startedAt, a.lastAt)} · ${clock(a.lastAt)}</span></div>${kidLines(a, kids)}</div>`;
}

/** parent = agent whose `spawned` holds my toolUseId, else my main session. */
function buildForest(st, agents) {
  const owner = new Map();
  agents.forEach((a) => (a.spawned || []).forEach((t) => owner.set(t, a)));
  const kids = new Map(), roots = new Map();
  for (const a of agents) {
    const p = a.toolUseId && owner.get(a.toolUseId);
    const nested = p && p !== a, key = nested ? p.id : a.session, bucket = nested ? kids : roots;
    if (!bucket.has(key)) bucket.set(key, []);
    bucket.get(key).push(a);
  }
  const byId = new Map((st.sessions || []).map((s) => [s.id, s]));
  return { kids, roots, byId };
}

const byStart = (x, y) => String(x.startedAt).localeCompare(String(y.startedAt));
const byNewest = (x, y) => String(y.lastAt).localeCompare(String(x.lastAt));

/** Lane of a top-level agent: running if it or any descendant runs. */
function laneOf(a, kids) {
  const busy = (x) => live(x) || (kids.get(x.id) || []).some(busy);
  return busy(a) ? 'running' : a.status === 'stopped' ? 'stopped' : 'finished';
}

function lanes(id, top, kids) {
  const g = { running: [], stopped: [], finished: [] };
  top.forEach((a) => g[laneOf(a, kids)].push(a));
  let html = '';
  if (g.running.length) html += `<div class="lane run"><div class="lane-h">▶ ${tr('nav.running')} <b>${g.running.length}</b></div>
    <div class="cards">${g.running.sort(byStart).map((a) => runCard(a, kids)).join('')}</div></div>`;
  if (g.stopped.length) html += `<div class="lane stop"><div class="lane-h">■ ${tr('lane.stop')} <b>${g.stopped.length}</b></div>
    <div class="rows">${g.stopped.sort(byNewest).map((a) => row(a, kids)).join('')}</div></div>`;
  if (g.finished.length) {
    const done = g.finished.sort(byNewest), full = view.more.has('lane:' + id), shown = full ? done : done.slice(0, DONE_PREVIEW);
    const more = done.length > DONE_PREVIEW ? `<button class="more" data-more="lane:${id}">${full ? tr('less') : tr('more', done.length - DONE_PREVIEW)}</button>` : '';
    html += `<div class="lane done"><div class="lane-h">✓ ${tr('lane.done')} <b>${done.length}</b><span class="sub">${tr('newestFirst')}</span></div>
      <div class="rows">${shown.map((a) => row(a, kids)).join('')}</div>${more}</div>`;
  }
  return html;
}

function sessionHead(s, u, mine, open_) {
  const [cls, label] = sessStatus(s.status), f = fam(s.model);
  const n = (k) => mine.filter((a) => a.status === k).length, read = mine.reduce((t, a) => t + (a.readTokens || 0), 0);
  const counts = [n('running') && `<span class="n-run">▶ ${n('running')} ${tr('st.running')}</span>`,
    n('quiet') && `<span class="n-quiet">… ${n('quiet')} ${tr('st.quiet')}</span>`, n('stopped') && `<span class="n-stop">■ ${n('stopped')} ${tr('st.stopped')}</span>`,
    n('finished') && `<span>✓ ${n('finished')} ${tr('st.finished')}</span>`, `<span>${tr('readN', fmt(read))}</span>`].filter(Boolean).join('');
  return `<div class="shead" data-toggle="${s.id}" style="--c:${MODELS[f]}">
    <span class="caret">${open_ ? '▾' : '▸'}</span>
    <span class="stitle" data-open="${s.id}" title="${tr('sessReport')}">${esc(s.title || tr('session', s.id.slice(0, 8)))}</span>
    <span class="badge ${cls}">${label}</span><span class="sub">${sw(f)}${esc((s.model || '').replace('claude-', ''))} · ${orgUsage(u, s.id)}</span>
    <span class="counts">${counts}</span></div>`;
}

/** HTML for list mode: every session that has shown agents, running sessions first. */
function renderLanes(st, shown) {
  const { kids, roots, byId } = buildForest(st, shown);
  const mineOf = (id) => shown.filter((a) => a.session === id), running = (id) => mineOf(id).some(live);
  const newest = (id) => Math.max(...mineOf(id).map((a) => Date.parse(a.lastAt) || 0));
  const order = [...roots.keys()].sort((x, y) => running(y) - running(x) || newest(y) - newest(x));
  return order.map((id) => {
    const s = byId.get(id) || { id, title: '', status: 'idle', model: '' };
    const open_ = openOver.has(id) ? openOver.get(id) : running(id) || order.length === 1;
    const body = open_ ? `<div class="lanes">${lanes(id, roots.get(id) || [], kids)}</div>` : '';
    return `<div class="tblock${open_ ? '' : ' dim'}" data-sid="${id}">${sessionHead(s, st.usage, mineOf(id), open_)}${body}</div>`;
  }).join('') || `<p class="sub">${tr('noMatch')}</p>`;
}
