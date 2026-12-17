// "Main Claude sessions" card: what each recently active session is doing and roughly how much of the
// account's 5-hour / weekly limit it used. Loaded before monitor.js; uses its helpers (esc, fmt, clock, sw, fam, $, open) at call time.
const SESSION_STATUS = { running: ['running', '▶ đang chạy'], waiting: ['finished', '⏸ chờ bạn'], idle: ['stopped', '■ im lặng'] };
const pct = (v) => (v == null ? '?' : v < 0.1 && v > 0 ? '<0.1%' : v.toFixed(1) + '%');
const resetAt = (t) => (t ? new Date(t).toLocaleString('vi-VN', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '?');

function usageLine(u, id) {
  if (!u?.ready) return '<span class="sub">đang tính % giới hạn…</span>';
  const s = u.bySession[id] || {};
  const tip = 'Ước tính: chi phí token của phiên này (kể cả agent con) / tổng chi phí mọi phiên Claude Code trên máy trong cùng khung, nhân với % tài khoản. Không tính phần dùng trên claude.ai.';
  if (u.account.five == null) {
    return `<span class="sub" title="${tip}">chiếm ${pct(s.fiveShare * 100)} lượng dùng 5h · ${pct(s.weekShare * 100)} tuần</span>`;
  }
  return `<span title="${tip}">≈ 5h: <b>${pct(s.five)}</b> · tuần: <b>${pct(s.week)}</b></span>`;
}

function renderSessions(st) {
  const list = (st.sessions || []).filter((x) => x.lastAt && Date.parse(st.now) - Date.parse(x.lastAt) < 30 * 60e3), u = st.usage;
  const a = u?.account;
  $('sessSum').innerHTML = (a?.five != null
    ? `Tài khoản: 5h <b>${pct(a.five)}</b> (reset ${resetAt(a.fiveResetsAt)}) · tuần <b>${pct(a.week)}</b> (reset ${resetAt(a.weekResetsAt)})`
    : 'Chưa có số % tài khoản (cần hook ghi cache giới hạn)') + ' · phiên hoạt động trong 30 phút qua';
  $('sessions').innerHTML = list.map((x) => {
    const [cls, label] = SESSION_STATUS[x.status] || SESSION_STATUS.idle, f = fam(x.model);
    return `<div class="agent ${open.has(x.id) ? 'open' : ''}" data-id="${x.id}">
      <div class="head"><span class="desc">${esc(x.title)}</span><span class="badge ${cls}">${label}</span>
        <span class="model">${sw(f)}${esc((x.model || '').replace('claude-', ''))}</span>
        <span class="sub">${x.lastAt ? clock(x.lastAt) : ''} · ngữ cảnh ${fmt(x.context)}</span>
        ${usageLine(u, x.id)}</div>
      <div class="body">${x.prompt ? `<p class="sub">Yêu cầu gần nhất: ${esc(x.prompt)}</p>` : ''}${x.lastText ? `<p class="last">${esc(x.lastText)}</p>` : ''}<ol>${x.steps.map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol></div></div>`;
  }).join('') || '<p class="sub">Không có phiên nào hoạt động trong 30 phút qua.</p>';
}
