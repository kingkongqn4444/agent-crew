// The ops page at the top of Details: number cards, limits, action grid, bars, then search, filters and the table.
// Loaded after monitor-ops-grid.js; uses `view`, `matches` and the monitor.js / monitor-sessions.js helpers.
const OPS_ROWS_SHOWN = 12, OPS_FILTERS = ['all', 'running', 'quiet', 'finished', 'stopped', 'warn'];
view.q = '';
const num = (v) => (typeof v === 'number' ? v.toLocaleString(LOC(), { maximumFractionDigits: 1 }) : '?');

/** Agents between their start and last activity (still working: until now), at `n` moments. */
function concurrencyLine(agents, from, to, n) {
  const spans = agents.map((a) => [Date.parse(a.startedAt), live(a) ? to : Date.parse(a.lastAt)]);
  return Array.from({ length: n }, (_, i) => { const t = from + ((to - from) * i) / (n - 1); return spans.filter(([s, e]) => s <= t && t <= e).length; });
}

/** Actions per minute in the last complete bucket, and in the busiest complete bucket of the window. */
function rateNow(counts, step, t0, now) {
  const last = Math.floor(now / step) - 1, per = step / 60_000;
  const inWin = Object.entries(counts).filter(([k]) => k <= last && (+k + 1) * step > t0).map(([, n]) => n);
  return { now: (counts[last] || 0) / per, peak: Math.max(0, ...inWin) / per };
}

/** The card numbers; `counts` is null when the server sent no activity, and those stay unknown. */
function opsStats(st, scoped, t0, counts) {
  const now = Date.parse(st.now), step = st.activity?.step;
  const out = { run: scoped.filter((a) => a.status === 'running').length, quiet: scoped.filter((a) => a.status === 'quiet').length,
    reread: scoped.reduce((s, a) => s + (a.readTokens || 0), 0), calls: '?', rate: '?', peak: '?', bars: null };
  if (!counts) return out;
  const merged = mergeBuckets(counts, step, t0, now), rate = rateNow(counts, step, t0, now);
  return { ...out, bars: merged, calls: merged.bars.reduce((s, b) => s + b.n, 0), rate: rate.now, peak: rate.peak };
}

/** Status filter plus free text over the task, role, type, model and id. */
function filterAgents(list, status, q) {
  const needle = q.trim().toLowerCase();
  return list.filter((a) => matches(a, status) && (!needle
    || [a.description, role(a.agentType), a.agentType, a.model, a.id].join(' ').toLowerCase().includes(needle)));
}

const spark = (body) => `<svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
function sparkLine(values) {
  const max = Math.max(1, ...values), dx = 100 / Math.max(1, values.length - 1);
  return spark(`<polyline points="${values.map((v, i) => `${(i * dx).toFixed(1)},${(30 - (v / max) * 28).toFixed(1)}`).join(' ')}"/>`);
}
function sparkBars(values) {
  const max = Math.max(1, ...values), w = 100 / Math.max(1, values.length);
  return spark(values.map((v, i) => `<rect x="${(i * w).toFixed(1)}" y="${(32 - (v / max) * 30).toFixed(1)}" width="${(w * 0.7).toFixed(1)}" height="${((v / max) * 30).toFixed(1)}"/>`).join(''));
}

function opsCards(s, scoped, t0, now, hours) {
  const counts = (s.bars?.bars || []).map((b) => b.n);
  let total = 0;
  const card = (title, value, sub, chart) => `<div class="op-card"><div><span>${esc(title)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div>${chart}</div>`;
  return card(tr('op.now'), num(s.run + s.quiet), tr('op.nowSub', s.run, s.quiet), sparkLine(concurrencyLine(scoped, t0, now, 40)))
    + card(tr('op.calls'), num(s.calls), tr('op.callsSub', hours), s.bars ? sparkLine(counts.map((n) => (total += n))) : '')
    + card(tr('op.rate'), num(s.rate), tr('op.rateSub', num(s.peak)), s.bars ? sparkBars(counts.slice(-30)) : '');
}

function opsLimits(st, s) {
  const a = st.usage?.account;
  const acct = a?.five != null ? tr('acct', esc(pct(a.five)), esc(resetAt(a.fiveResetsAt)), esc(pct(a.week)), esc(resetAt(a.weekResetsAt))) : esc(tr('noAcct'));
  return `<span>${esc(tr('op.c.read'))}: <b>${esc(fmt(s.reread))}</b></span><span>${acct}</span>`;
}

function opsRow(a) {
  const known = (v, show) => (v == null || v === '' ? '?' : esc(show(v)));
  return `<tr><td>${known(a.startedAt, clock)}</td><td class="op-who"><b>${esc(a.description)}</b><small>${esc(role(a.agentType))}</small></td>
    <td class="op-model">${known(a.model, (m) => m.replace('claude-', ''))}</td><td class="n">${known(a.toolCalls, num)}</td><td class="n">${known(a.readTokens, fmt)}</td>
    <td class="n">${known(a.startedAt, (t) => span(t, live(a) ? undefined : a.lastAt))}</td><td>${badge(a.status)}</td>
    <td><button class="op-log" data-open="${esc(a.id)}" aria-label="${esc(`${tr('op.log')}: ${a.description}`)}">${esc(tr('op.log'))}</button></td></tr>`;
}

function opsFilters(scoped) {
  return OPS_FILTERS.map((f) => {
    const name = f === 'all' ? tr('op.f.all') : f === 'warn' ? tr('warnings') : tr('st.' + f);
    return `<button class="op-f${view.status === f ? ' on' : ''}" data-status="${f}" aria-pressed="${view.status === f}">${esc(name)} <b>${scoped.filter((a) => matches(a, f)).length}</b></button>`;
  }).join('');
}

function opsTable(scoped) {
  const list = filterAgents(scoped, view.status, view.q).sort((x, y) => String(y.startedAt).localeCompare(String(x.startedAt)));
  if (!list.length) return `<p class="op-none">${esc(tr('bd.empty'))}</p>`;
  const full = view.more.has('ops'), rest = list.length - OPS_ROWS_SHOWN;
  const head = ['start', 'agent', 'model', 'calls', 'read', 'time', 'status'].map((c) => `<th>${esc(tr('op.c.' + c))}</th>`).join('');
  return `<div class="op-scroll"><table><thead><tr>${head}<th></th></tr></thead><tbody>${(full ? list : list.slice(0, OPS_ROWS_SHOWN)).map(opsRow).join('')}</tbody></table></div>`
    + (rest > 0 ? `<button class="more" data-more="ops">${full ? tr('less') : tr('more', rest)}</button>` : '');
}

/** Replace a block only when its HTML changed, keeping keyboard focus on the same button. */
const opsHtml = new Map();
function setOps(id, html) {
  if (opsHtml.get(id) === html) return;
  const el = $(id), at = el.contains?.(document.activeElement) ? Object.entries(document.activeElement.dataset)[0] : null;
  const left = el.querySelector?.('.op-scroll')?.scrollLeft || 0;
  el.innerHTML = html; opsHtml.set(id, html);
  if (left) el.querySelector('.op-scroll')?.scrollTo(left, 0); // the table keeps its sideways scroll
  if (at) el.querySelector(`[data-${at[0]}="${CSS.escape(at[1])}"]`)?.focus();
}

/** The frame is built once, so the search box and the grid are never replaced. */
function opsFrame() {
  if ($('opsCells')) return;
  $('ops').innerHTML = `<div class="op-title" id="opsTitle"></div><div class="op-cards" id="opsCards"></div><div class="op-limits" id="opsLimits"></div>
    <div class="op-panel"><div class="op-head" id="opsGridHead"></div><div class="op-grid" id="opsCells" role="img"></div><p class="op-none" id="opsNone" hidden></p></div>
    <div class="op-panel"><div class="op-head" id="opsChartHead"></div><div class="op-chart" id="opsChart"></div></div>
    <div class="op-tools"><input type="search" id="opsSearch" autocomplete="off"><div class="op-filters" id="opsFilters"></div></div>
    <div class="op-panel" id="opsTable"></div>`;
  $('opsSearch').addEventListener('input', (e) => { view.q = e.target.value; render(); });
  // health() runs on a failed fetch too, when nothing else is redrawn: follow it so "Live" does not stay up.
  new MutationObserver(opsTitle).observe($('health'), { attributes: true });
  window.addEventListener('resize', render);
}

function opsTitle() {
  setOps('opsTitle', `<h2>${esc(tr('op.title'))}</h2><span class="op-pill${online ? ' on' : ''}"><i></i>${esc(tr(online ? 'op.live' : 'op.offline'))}</span>`);
}

function renderOps(st, scoped, t0, hours) {
  opsFrame(); opsTitle();
  const now = Date.parse(st.now), act = st.activity, byId = new Map(st.agents.map((a) => [a.id, a]));
  const s = opsStats(st, scoped, t0, act ? bucketCounts(act.buckets, view.session) : null);
  setOps('opsCards', opsCards(s, scoped, t0, now, hours));
  setOps('opsLimits', opsLimits(st, s));
  const cells = opsCells(act, byId, view.session, t0);
  const shown = paintGrid($('opsCells'), cells, byId, `${view.session}|${hours}`) || [];
  const count = [0, 1, 2, 3].map((n) => shown.filter((c) => c.state === n).length);
  setOps('opsGridHead', `<div><h3>${esc(tr('op.grid'))}</h3><small>${esc(tr('op.gridHint'))}${s.calls > shown.length ? ` · ${esc(tr('op.gridShown', num(shown.length), num(s.calls)))}` : ''}</small></div>
    <div class="op-legend">${count.map((n, i) => `<span><i class="s${i}"></i>${esc(tr('op.s' + i))} <b>${n}</b></span>`).join('')}</div>`);
  $('opsCells').setAttribute('aria-label', tr('op.gridLabel', ...count));
  $('opsNone').hidden = shown.length > 0; $('opsNone').textContent = act ? tr('op.none') : '?';
  setOps('opsChartHead', `<h3>${esc(tr('op.chart'))}</h3>`);
  setOps('opsChart', s.bars ? chartHtml(s.bars, t0, now) : '<p class="op-none">?</p>');
  $('opsSearch').placeholder = tr('op.search'); $('opsSearch').setAttribute('aria-label', tr('op.search'));
  setOps('opsFilters', opsFilters(scoped));
  setOps('opsTable', opsTable(scoped));
}
