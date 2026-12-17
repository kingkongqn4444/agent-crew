// "Main Claude sessions" card: what each recently active session is doing and roughly how much of the
// account's 5-hour / weekly limit it used. Loaded before monitor.js; uses its helpers (esc, fmt, clock, sw, fam, $, open) at call time.
const SESSION_CLS = { running: 'running', waiting: 'finished', idle: 'stopped' };
/** [badge class, label] for a main session's status. */
const sessStatus = (s) => (SESSION_CLS[s] ? [SESSION_CLS[s], tr('ss.' + s)] : [SESSION_CLS.idle, tr('ss.idle')]);
const pct = (v) => (v == null ? '?' : v < 0.1 && v > 0 ? '<0.1%' : v.toFixed(1) + '%');
const resetAt = (t) => (t ? new Date(t).toLocaleString(LOC(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '?');

function usageLine(u, id) {
  if (!u?.ready) return `<span class="sub">${tr('calcLimit')}</span>`;
  const s = u.bySession[id] || {};
  const tip = tr('shareTip');
  if (u.account.five == null) {
    return `<span class="sub" title="${tip}">${tr('share', pct(s.fiveShare * 100), pct(s.weekShare * 100))}</span>`;
  }
  return `<span title="${tip}">≈ 5h: <b>${pct(s.five)}</b> · ${tr('wk')}: <b>${pct(s.week)}</b></span>`;
}

function renderSessions(st) {
  const list = (st.sessions || []).filter((x) => x.lastAt && Date.parse(st.now) - Date.parse(x.lastAt) < 30 * 60e3), u = st.usage;
  const a = u?.account;
  $('sessSum').innerHTML = (a?.five != null
    ? tr('acct', pct(a.five), resetAt(a.fiveResetsAt), pct(a.week), resetAt(a.weekResetsAt))
    : tr('noAcct')) + tr('active30');
  $('sessions').innerHTML = list.map((x) => {
    const [cls, label] = sessStatus(x.status), f = fam(x.model);
    return `<div class="agent ${open.has(x.id) ? 'open' : ''}" data-id="${x.id}">
      <div class="head"><span class="desc">${esc(x.title)}</span><span class="badge ${cls}">${label}</span>
        <span class="model">${sw(f)}${esc((x.model || '').replace('claude-', ''))}</span>
        <span class="sub">${x.lastAt ? clock(x.lastAt) : ''} · ${tr('ctx')} ${fmt(x.context)}</span>
        ${usageLine(u, x.id)}</div>
      <div class="body">${x.prompt ? `<p class="sub">${tr('lastPrompt')}: ${esc(x.prompt)}</p>` : ''}${x.lastText ? `<p class="last">${esc(x.lastText)}</p>` : ''}<ol>${x.steps.map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol></div></div>`;
  }).join('') || `<p class="sub">${tr('noSess30')}</p>`;
}
