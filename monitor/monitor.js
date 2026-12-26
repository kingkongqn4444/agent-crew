// Agent dashboard core: shared helpers, the fetch loop, and the lower "detailed log" sections
// (waste warnings, agent timeline, tokens per model, context bars, agent detail list).
// The top shell (nav, tiles, map, queue, detail, feed) lives in monitor-side-panels.js / monitor-org-chart.js.
const MODELS = { opus: 'var(--opus)', sonnet: 'var(--sonnet)', haiku: 'var(--haiku)' };
const STATUS = { running: ['▶'], quiet: ['…'], finished: ['✓'], stopped: ['■'] }; // icons; labels come from tr('st.*')
const open = new Set();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(Math.round(n || 0));
const fam = (m) => /opus/.test(m) ? 'opus' : /haiku/.test(m) ? 'haiku' : /sonnet/.test(m) ? 'sonnet' : 'opus';
const clock = (t) => new Date(t).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });
const badge = (s) => `<span class="badge ${s}">${STATUS[s][0]} ${tr('st.' + s)}</span>`;
const sw = (f) => `<span class="sw" style="background:${MODELS[f]}"></span>`;
const ROLES = { 'crew-arch': 'arch', 'kd-architect': 'arch', 'crew-dev': 'dev', 'kd-builder': 'dev',
  'crew-run': 'run', 'kd-runner': 'run', 'crew-check': 'check', 'kd-inspector': 'check', 'crew-art': 'art', 'kd-artist': 'art' };
const role = (type) => { const k = ROLES[(type || '').replace(/^crew:/, '')]; return k ? tr('role.' + k) : type || 'Agent'; };
const live = (a) => a.status === 'running' || a.status === 'quiet'; // quiet is silent, not stopped
const STATUS_COLOR = { running: 'var(--good)', quiet: 'var(--quiet)', finished: 'var(--mute)', stopped: 'var(--warning)' };
const chip = (a) => `<span class="chip">${esc(role(a.agentType))}</span>`;
const warnOf = (a) => (a.warnings?.length ? ` <span class="warn" title="${esc(a.warnings.map(wt).join(' · '))}">⚠</span>` : '');
const STEP_BUDGET = 60; // crew rule: at most 60 tool calls per agent; progress bars show steps used of this budget
const stepPct = (a) => Math.round((a.toolCalls / STEP_BUDGET) * 100);
/** "12 min" / "1h05" between two ISO times (end defaults to now). */
function span(from, to) {
  const m = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 60000));
  return tr('span', m);
}
const BOT = '<svg class="bot" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v3"/><circle cx="12" cy="2.6" r="1"/><rect x="4" y="6" width="16" height="12" rx="5"/><circle cx="9" cy="12" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/><path d="M2 11v3M22 11v3"/></svg>';

function timeline(list, now, hours) {
  const t1 = now, t0 = now - hours * 3600e3;
  const rows = list.filter((a) => a.lastAt && Date.parse(a.lastAt) >= t0).slice(0, 30);
  const W = 900, L = 230, R = 12, RH = 20, top = 22, H = top + rows.length * RH + 6;
  const x = (t) => L + ((Math.max(t, t0) - t0) / (t1 - t0)) * (W - L - R);
  const ticks = [];
  const step = hours <= 3 ? 1800e3 : hours <= 6 ? 3600e3 : 4 * 3600e3;
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${tr('tlTitle')}">`;
  s += ticks.map((t) => `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H}"/><text x="${x(t)}" y="12" text-anchor="middle">${clock(t)}</text>`).join('');
  s += `<line class="now" x1="${x(t1)}" x2="${x(t1)}" y1="${top - 6}" y2="${H}"/>`;
  rows.forEach((a, i) => {
    const y = top + i * RH, a0 = Date.parse(a.startedAt), a1 = a.status === 'running' ? t1 : Date.parse(a.lastAt);
    const bx = x(a0), bw = Math.max(4, x(a1) - bx), f = fam(a.model);
    const name = a.description.length > 34 ? a.description.slice(0, 33) + '…' : a.description;
    s += `<text class="lbl" x="${L - 26}" y="${y + 13}" text-anchor="end">${esc(name)}</text>`;
    s += `<text x="${L - 8}" y="${y + 13}" text-anchor="end" style="fill:${STATUS_COLOR[a.status]}">${STATUS[a.status][0]}</text>`;
    s += `<rect data-id="${a.id}" x="${bx}" y="${y + 3}" width="${bw}" height="${RH - 6}" rx="4" fill="${MODELS[f]}" opacity="${a.status === 'running' ? 1 : 0.75}"/>`;
  });
  $('timeline').innerHTML = rows.length ? s + '</svg>' : `<p class="sub">${tr('noAgentsWin')}</p>`;
  $('legend').innerHTML = Object.keys(MODELS).map((f) => `<span>${sw(f)}${f[0].toUpperCase() + f.slice(1)}</span>`).join('');
}

function byModel(all) {
  const sum = { opus: 0, sonnet: 0, haiku: 0 };
  all.forEach((a) => { sum[fam(a.model)] += a.outTokens; });
  const max = Math.max(1, ...Object.values(sum));
  $('byModel').innerHTML = Object.entries(sum).map(([f, v]) =>
    `<div class="hbar" title="${f}: ${v.toLocaleString()} token"><span>${sw(f)}${f[0].toUpperCase() + f.slice(1)}</span><div class="track"><div class="fill" style="width:${(v / max) * 100}%;background:${MODELS[f]}"></div></div><span class="num">${fmt(v)}</span></div>`).join('');
  const run = all.filter(live);
  $('ctxBars').innerHTML = run.length ? run.map((a) => {
    const pct = Math.min(100, a.context / 2000), warn = pct >= 60;
    return `<div class="hbar" title="${esc(a.description)}: ${fmt(a.context)} / 200K"><span>${esc(a.description.slice(0, 12))}</span><div class="track"><div class="fill" style="width:${pct}%;background:${warn ? 'var(--warning)' : MODELS[fam(a.model)]}"></div></div><span class="num">${warn ? '⚠ ' : ''}${Math.round(pct)}%</span></div>`;
  }).join('') : `<p class="sub">${tr('noRunning')}</p>`;
}

const wtext = (a) => a.warnings.map((w) => esc(wt(w))).join(' · ');

/** Waste card: most common habits first, then the 8 costliest flagged agents (by tokens re-read). */
function waste(list) {
  const bad = list.filter((a) => a.warnings?.length).sort((x, y) => (y.readTokens || 0) - (x.readTokens || 0));
  $('wasteCard').hidden = !bad.length;
  const count = {};
  bad.forEach((a) => a.warnings.forEach((w) => { count[w.k] = (count[w.k] || 0) + 1; }));
  const habits = Object.entries(count).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${tr('kind.' + k)}: <b>${n}</b>`).join(' · ');
  $('wasteSum').innerHTML = tr('wasteSum', bad.length, list.length, habits);
  $('waste').innerHTML = bad.slice(0, 8).map((a) => `<li><b>${esc(a.description)}</b> <span class="sub">${esc((a.model || '').replace('claude-', ''))} · ${tr('reread', fmt(a.readTokens || 0))}</span><br>${wtext(a)}</li>`).join('');
}

/** First readable line of an agent's last message, without Markdown marks. */
const gist = (t) => (String(t || '').split('\n').map((l) => l.replace(/^[\s#>*|-]+|[*`]|\|/g, '').trim()).find((l) => l.length > 3) || '').slice(0, 160);

/** One clickable line per agent: result, name, what it is doing or said last, when and how long. Numbers live in the drawer. */
function agents(list) {
  const row = (a) => {
    const run = live(a), text = run ? nowText(a) : gist(a.lastText);
    const when = run ? tr('al.for', span(a.startedAt)) : tr('al.took', clock(a.lastAt), span(a.startedAt, a.lastAt));
    return `<button class="arow" data-open="${esc(a.id)}">${badge(a.status)}<span class="a-main"><b>${esc(a.description)}</b>${text ? `<small>${esc(text)}</small>` : ''}</span><span class="a-when">${when}</span></button>`;
  };
  $('agents').innerHTML = list.length ? cut('agents', list).map(row).join('') + moreBtn('agents', list.length) : `<p class="sub">${tr('noAgents')}</p>`;
}

let last = null, online = true;
async function tick() {
  try { last = await (await fetch('/api/state')).json(); online = true; } catch { online = false; health(0); return; }
  render();
}

/** Draw everything from the last fetched state (also called after a click changes the view). */
function render() {
  if (!last) return;
  const now = Date.parse(last.now), hours = Number($('win').value);
  const t0 = now - hours * 3600e3, inWin = last.agents.filter((a) => a.lastAt && Date.parse(a.lastAt) >= t0);
  const projects = new Set([...inWin, ...(last.sessions || []).filter((s) => Date.parse(s.lastAt) >= t0)].map((x) => x.project));
  $('plan').textContent = tr('watching', inWin.length, projects.size, hours);
  $('stamp').textContent = new Date(now).toLocaleTimeString(LOC());
  if (pageView === 'simple') { health(0); renderSimple(last); refreshDrawer(); return; }
  const { scoped, shown } = renderShell(last, inWin, t0);
  renderReport(last); renderOrg(last, shown, scoped); renderSessions(last); refreshDrawer();
  waste(inWin); timeline(shown, now, hours); byModel(inWin); agents(shown);
}

document.addEventListener('click', (e) => {
  const card = e.target.closest('.agent .head')?.parentElement; if (!card) return;
  const id = card.dataset.id; open.has(id) ? open.delete(id) : open.add(id); card.classList.toggle('open');
});
document.addEventListener('mousemove', (e) => {
  const id = e.target.dataset?.id, tip = $('tip');
  const a = id && e.target.tagName === 'rect' && last?.agents.find((x) => x.id === id);
  if (!a) { tip.hidden = true; return; }
  tip.innerHTML = `<b>${esc(a.description)}</b><br>${badge(a.status)} · ${esc(a.model)}<br>${clock(a.startedAt)} → ${a.status === 'running' ? tr('now') : clock(a.lastAt)} · ${tr('uses', a.toolCalls)} · ${tr('rw', fmt(a.readTokens || 0), fmt(a.outTokens))}<br>${tr('Ctx')} ${fmt(a.context)} / 200K${a.steps[0] ? `<br><span class="sub">${esc(a.steps[0].text)}</span>` : ''}`;
  tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 330) + 'px'; tip.style.top = e.clientY + 14 + 'px';
});
$('win').addEventListener('change', render);
$('stats').addEventListener('toggle', render); // the timeline is drawn to its visible width
window.addEventListener('DOMContentLoaded', () => { tick(); setInterval(tick, 3000); });
