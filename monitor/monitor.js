// Agent dashboard: stat tiles, waste warnings, agent timeline (Gantt), tokens per model, context bars, plan kanban, agent detail list.
const MODELS = { opus: 'var(--opus)', sonnet: 'var(--sonnet)', haiku: 'var(--haiku)' };
const STATUS = { running: ['▶', 'đang chạy'], finished: ['✓', 'xong'], stopped: ['■', 'đã dừng'] };
const COLS = [['pending', 'Chờ'], ['in-progress', 'Đang làm'], ['completed', 'Xong'], ['blocked', 'Kẹt']];
const open = new Set();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const fam = (m) => /opus/.test(m) ? 'opus' : /haiku/.test(m) ? 'haiku' : /sonnet/.test(m) ? 'sonnet' : 'opus';
const clock = (t) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const badge = (s) => `<span class="badge ${s}">${STATUS[s][0]} ${STATUS[s][1]}</span>`;
const sw = (f) => `<span class="sw" style="background:${MODELS[f]}"></span>`;

function tiles(all) {
  const n = (s) => all.filter((a) => a.status === s).length;
  const out = all.reduce((s, a) => s + a.outTokens, 0);
  const steps = all.reduce((s, a) => s + a.toolCalls, 0);
  const read = all.reduce((s, a) => s + (a.readTokens || 0), 0);
  $('tiles').innerHTML = [
    ['<span class="badge running">▶</span> Đang chạy', n('running')],
    ['<span class="badge finished">✓</span> Xong', n('finished')],
    ['<span class="badge stopped">■</span> Đã dừng', n('stopped')],
    ['Token đọc lại (chi phí chính)', fmt(read)], ['Token viết ra', fmt(out)], ['Tổng số bước', fmt(steps)],
    ['⚠ Agent lãng phí', all.filter((a) => a.warnings?.length).length],
  ].map(([k, v]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
}

function timeline(list, now, hours) {
  const t1 = now, t0 = now - hours * 3600e3;
  const rows = list.filter((a) => a.lastAt && Date.parse(a.lastAt) >= t0).slice(0, 30);
  const W = 900, L = 230, R = 12, RH = 20, top = 22, H = top + rows.length * RH + 6;
  const x = (t) => L + ((Math.max(t, t0) - t0) / (t1 - t0)) * (W - L - R);
  const ticks = [];
  const step = hours <= 3 ? 1800e3 : hours <= 6 ? 3600e3 : 4 * 3600e3;
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Dòng thời gian agent">`;
  s += ticks.map((t) => `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H}"/><text x="${x(t)}" y="12" text-anchor="middle">${clock(t)}</text>`).join('');
  s += `<line class="now" x1="${x(t1)}" x2="${x(t1)}" y1="${top - 6}" y2="${H}"/>`;
  rows.forEach((a, i) => {
    const y = top + i * RH, a0 = Date.parse(a.startedAt), a1 = a.status === 'running' ? t1 : Date.parse(a.lastAt);
    const bx = x(a0), bw = Math.max(4, x(a1) - bx), f = fam(a.model);
    const name = a.description.length > 34 ? a.description.slice(0, 33) + '…' : a.description;
    s += `<text class="lbl" x="${L - 26}" y="${y + 13}" text-anchor="end">${esc(name)}</text>`;
    s += `<text x="${L - 8}" y="${y + 13}" text-anchor="end" style="fill:${a.status === 'running' ? 'var(--good)' : a.status === 'stopped' ? 'var(--warning)' : 'var(--mute)'}">${STATUS[a.status][0]}</text>`;
    s += `<rect data-id="${a.id}" x="${bx}" y="${y + 3}" width="${bw}" height="${RH - 6}" rx="4" fill="${MODELS[f]}" opacity="${a.status === 'running' ? 1 : 0.75}"/>`;
  });
  $('timeline').innerHTML = rows.length ? s + '</svg>' : '<p class="sub">Không có agent trong khung giờ này.</p>';
  $('legend').innerHTML = Object.keys(MODELS).map((f) => `<span>${sw(f)}${f[0].toUpperCase() + f.slice(1)}</span>`).join('');
}

function byModel(all) {
  const sum = { opus: 0, sonnet: 0, haiku: 0 };
  all.forEach((a) => { sum[fam(a.model)] += a.outTokens; });
  const max = Math.max(1, ...Object.values(sum));
  $('byModel').innerHTML = Object.entries(sum).map(([f, v]) =>
    `<div class="hbar" title="${f}: ${v.toLocaleString()} token"><span>${sw(f)}${f[0].toUpperCase() + f.slice(1)}</span><div class="track"><div class="fill" style="width:${(v / max) * 100}%;background:${MODELS[f]}"></div></div><span class="num">${fmt(v)}</span></div>`).join('');
  const run = all.filter((a) => a.status === 'running');
  $('ctxBars').innerHTML = run.length ? run.map((a) => {
    const pct = Math.min(100, a.context / 2000), warn = pct >= 60;
    return `<div class="hbar" title="${esc(a.description)}: ${fmt(a.context)} / 200K"><span>${esc(a.description.slice(0, 12))}</span><div class="track"><div class="fill" style="width:${pct}%;background:${warn ? 'var(--warning)' : MODELS[fam(a.model)]}"></div></div><span class="num">${warn ? '⚠ ' : ''}${Math.round(pct)}%</span></div>`;
  }).join('') : '<p class="sub">Không có agent nào đang chạy.</p>';
}

const KIND_LABEL = { ctx: 'quá 100K không bàn giao', steps: 'quá 60 bước', output: 'kết quả lệnh dài', image: 'ảnh cỡ lớn' };
const wtext = (a) => a.warnings.map((w) => esc(w.t)).join(' · ');

/** Waste card: most common habits first, then the 8 costliest flagged agents (by tokens re-read). */
function waste(list) {
  const bad = list.filter((a) => a.warnings?.length).sort((x, y) => (y.readTokens || 0) - (x.readTokens || 0));
  $('wasteCard').hidden = !bad.length;
  const count = {};
  bad.forEach((a) => a.warnings.forEach((w) => { count[w.k] = (count[w.k] || 0) + 1; }));
  const habits = Object.entries(count).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${KIND_LABEL[k] || k}: <b>${n}</b>`).join(' · ');
  $('wasteSum').innerHTML = `${bad.length}/${list.length} agent có cảnh báo. Hay gặp nhất: ${habits}`;
  $('waste').innerHTML = bad.slice(0, 8).map((a) => `<li><b>${esc(a.description)}</b> <span class="sub">${esc((a.model || '').replace('claude-', ''))} · đọc lại ${fmt(a.readTokens || 0)}</span><br>${wtext(a)}</li>`).join('');
}

function kanban(st) {
  $('planName').textContent = st.plan || '';
  $('kanban').innerHTML = COLS.map(([k, label]) => {
    const items = st.phases.filter((p) => p.status === k);
    return `<div class="col"><h3><span>${label}</span><span>${items.length}</span></h3>${items.map((p) => `<div class="pc ${k}"><b>${p.n}</b>${esc(p.name)}</div>`).join('')}</div>`;
  }).join('');
}

function agents(list) {
  $('agents').innerHTML = list.map((a) => {
    const f = fam(a.model), pct = Math.min(100, a.context / 2000);
    return `<div class="agent ${open.has(a.id) ? 'open' : ''}" data-id="${a.id}">
      <div class="head"><span class="desc">${a.warnings?.length ? `<span class="warn" title="${a.warnings.map((w) => esc(w.t)).join('&#10;')}">⚠</span> ` : ''}${esc(a.description)}</span>${badge(a.status)}
        <span class="model">${sw(f)}${esc((a.model || '').replace('claude-', ''))}</span>
        <span class="sub">${a.toolCalls} bước</span>
        <span title="ngữ cảnh ${fmt(a.context)} / 200K"><div class="ctx"><i style="width:${pct}%;background:${pct >= 60 ? 'var(--warning)' : MODELS[f]}"></i></div></span>
        <span class="sub">đọc ${fmt(a.readTokens || 0)} · viết ${fmt(a.outTokens)}</span></div>
      <div class="body">${a.warnings?.length ? `<p class="warnline">⚠ ${wtext(a)}</p>` : ''}${a.lastText ? `<p class="last">${esc(a.lastText)}</p>` : ''}<ol>${a.steps.map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol></div></div>`;
  }).join('') || '<p class="sub">Không có agent nào.</p>';
}

let last = null;
async function tick() {
  try { last = await (await fetch('/api/state')).json(); } catch { return; }
  const now = Date.parse(last.now), hours = Number($('win').value);
  const inWin = last.agents.filter((a) => a.lastAt && Date.parse(a.lastAt) >= now - hours * 3600e3);
  const shown = $('onlyRunning').checked ? inWin.filter((a) => a.status === 'running') : inWin;
  $('plan').textContent = `${inWin.length} agent trong ${hours} giờ qua`;
  $('stamp').textContent = 'cập nhật ' + new Date(now).toLocaleTimeString('vi-VN');
  tiles(inWin); waste(inWin); timeline(shown, now, hours); byModel(inWin); kanban(last); agents(shown);
}

document.addEventListener('click', (e) => {
  const card = e.target.closest('.agent .head')?.parentElement; if (!card) return;
  const id = card.dataset.id; open.has(id) ? open.delete(id) : open.add(id); card.classList.toggle('open');
});
document.addEventListener('mousemove', (e) => {
  const id = e.target.dataset?.id, tip = $('tip');
  const a = id && e.target.tagName === 'rect' && last?.agents.find((x) => x.id === id);
  if (!a) { tip.hidden = true; return; }
  tip.innerHTML = `<b>${esc(a.description)}</b><br>${badge(a.status)} · ${esc(a.model)}<br>${clock(a.startedAt)} → ${a.status === 'running' ? 'bây giờ' : clock(a.lastAt)} · ${a.toolCalls} bước · đọc ${fmt(a.readTokens || 0)} · viết ${fmt(a.outTokens)}<br>Ngữ cảnh ${fmt(a.context)} / 200K${a.steps[0] ? `<br><span class="sub">${esc(a.steps[0].text)}</span>` : ''}`;
  tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 330) + 'px'; tip.style.top = e.clientY + 14 + 'px';
});
$('win').addEventListener('change', tick); $('onlyRunning').addEventListener('change', tick);
tick(); setInterval(tick, 3000);
