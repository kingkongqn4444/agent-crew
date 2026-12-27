// Ops page pictures of the actions: the grid of squares (one per tool call) and the bars over time.
// Pure data functions first, then the drawing. Loaded before monitor-ops.js; uses monitor.js helpers (esc, clock, tr) at call time.
const OPS_ROWS = 12;

/** Actions of the chosen session and time window, oldest first, each with a key that survives refreshes. */
function opsCells(activity, byId, session, t0) {
  const seen = new Map(), out = [];
  for (const [i, t, state, kind] of activity?.cells || []) {
    const id = activity.agents[i], a = byId.get(id);
    if (!a || t < t0 || (session && a.session !== session)) continue;
    const base = `${id}:${t}:${kind}`, n = seen.get(base) || 0;
    seen.set(base, n + 1);
    out.push({ key: `${base}:${n}`, t, id, state, kind });
  }
  return out;
}

/**
 * Where each action sits. `prev` is the last result: a shown action keeps its square (empty once it is gone),
 * new ones go at the end, and whole rows leave at the top when the grid is full or a row has emptied.
 */
function placeCells(prev, cells, cols, rows) {
  const now = new Map(cells.map((c) => [c.key, c]));
  const slots = (prev?.slots || []).map((s) => ({ key: s.key, t: s.t, c: now.get(s.key) || null }));
  let floor = prev?.floor ?? -Infinity; // newest action that has left at the top: nothing that old comes back
  const have = new Set(slots.map((s) => s.key));
  cells.forEach((c) => { if (!have.has(c.key) && c.t > floor) slots.push({ key: c.key, t: c.t, c }); });
  while (slots.length > cols * rows || (slots.length >= cols && slots.slice(0, cols).every((s) => !s.c))) {
    floor = Math.max(floor, ...slots.splice(0, cols).map((s) => s.t));
  }
  return { slots, floor };
}

/** Counts per 2-minute bucket of one session, or of all of them. */
function bucketCounts(buckets, session) {
  const out = {};
  for (const counts of session ? [buckets[session] || {}] : Object.values(buckets)) {
    for (const [k, n] of Object.entries(counts)) out[k] = (out[k] || 0) + n;
  }
  return out;
}

/** At most `max` bars from t0 to now, each a whole number of buckets wide and starting on a fixed clock boundary. */
function mergeBuckets(counts, step, t0, now, max = 90) {
  const size = step * Math.max(1, Math.ceil((now - t0) / (max - 1) / step));
  const bars = [];
  for (let t = Math.floor(t0 / size) * size; t <= now; t += size) bars.push({ t, n: 0 });
  for (const [k, n] of Object.entries(counts)) {
    const t = k * step;
    if (t + step > t0 && t <= now) bars[Math.floor((t - bars[0].t) / size)].n += n;
  }
  return { size, bars };
}

/** Smallest round number at or above `max` whose half is round too. */
function niceTop(max) {
  if (max <= 2) return 2;
  const pow = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 6, 8, 10].map((m) => m * pow).find((v) => v >= max && v % 2 === 0);
}

function chartHtml({ size, bars }, t0, now) {
  const top = niceTop(Math.max(0, ...bars.map((b) => b.n))), from = bars[0].t, wide = bars.length * size;
  const every = [30, 60, 120, 240, 360, 720].map((m) => m * 60_000).find((m) => (now - t0) / m <= 6) || 1440 * 60_000;
  const zone = new Date(now).getTimezoneOffset() * 60_000, times = [];
  for (let t = Math.ceil((from - zone) / every) * every + zone; t <= now; t += every) times.push(t);
  const empty = bars.every((b) => !b.n) ? `<p class="op-none">${esc(tr('op.none'))}</p>` : '';
  return `<div class="op-y"><span>${top}</span><span>${top / 2}</span><span>0</span></div>
    <div class="op-plot">${bars.map((b) => `<b title="${esc(`${clock(b.t)}–${clock(b.t + size)} · ${tr('op.calls')}: ${b.n}`)}"><i style="height:${(b.n / top) * 100}%"></i></b>`).join('')}${empty}</div>
    <div class="op-x">${times.map((t) => `<span style="left:${((t - from) / wide) * 100}%;transform:translateX(-${((t - from) / wide) * 100}%)">${esc(clock(t))}</span>`).join('')}</div>`;
}

let opsPlaced = null, opsPlacedFor = '';

/** Draw the squares in place: the grid is never rebuilt, only squares that changed are touched. */
function paintGrid(el, cells, byId, scope) {
  const cols = Math.floor((el.clientWidth + 3) / 17);
  if (!(cols >= 1)) return null; // hidden or not laid out yet
  const first = opsPlacedFor !== `${scope}|${cols}`;
  const before = new Set((first ? [] : opsPlaced.slots).map((s) => s.key));
  opsPlaced = placeCells(first ? null : opsPlaced, cells, cols, OPS_ROWS);
  opsPlacedFor = `${scope}|${cols}`;
  el.style.setProperty('--cols', cols);
  while (el.children.length > cols * OPS_ROWS) el.lastChild.remove();
  while (el.children.length < cols * OPS_ROWS) el.append(document.createElement('i'));
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  [...el.children].forEach((sq, i) => {
    const c = opsPlaced.slots[i]?.c, cls = c ? `s${c.state}` : '';
    const title = c ? `${byId.get(c.id).description} · ${tr('bd.k.' + c.kind)} · ${clock(c.t)}` : '';
    const isNew = c && !first && !before.has(c.key);
    if (sq.className !== cls) sq.className = cls;
    if (sq.title !== title) sq.title = title;
    if (!c) delete sq.dataset.open;
    else if (sq.dataset.open !== c.id) sq.dataset.open = c.id;
    if (isNew && !calm) sq.animate?.([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 450);
  });
  return opsPlaced.slots.filter((s) => s.c).map((s) => s.c);
}
