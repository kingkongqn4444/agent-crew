// Right-side report drawer for an agent or a main session. Re-rendered on every state refresh, but the DOM is only
// touched when the HTML changed, and the scroll position is restored, so it does not flicker.
let drawerId = null, drawerHtml = '';

/** Tiny safe markdown: escape first, then fences, headings, lists, tables, **bold**, `code`. */
function md(src) {
  const inline = (t) => t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const parts = esc(src).split(/```[^\n]*\n?/);
  return parts.map((seg, i) => {
    if (i % 2) return `<pre><code>${seg.replace(/\n$/, '')}</code></pre>`;
    const out = []; let list = null, table = null;
    const close = () => { if (list) out.push(`</${list}>`); list = null; if (table) out.push('</table>'); table = null; };
    for (const raw of seg.split('\n')) {
      const line = raw.trimEnd(), h = line.match(/^#{1,6}\s+(.*)/), ul = line.match(/^\s*[-*]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/);
      if (/^\s*\|.*\|\s*$/.test(line)) {
        const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim());
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
        if (list) close();
        const tag = table ? 'td' : 'th'; if (!table) { out.push('<table>'); table = true; }
        out.push(`<tr>${cells.map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`); continue;
      }
      if (table) close();
      if (ul || ol) {
        const want = ul ? 'ul' : 'ol'; if (list !== want) { close(); out.push(`<${want}>`); list = want; }
        out.push(`<li>${inline((ul || ol)[1])}</li>`); continue;
      }
      close();
      if (h) out.push(`<h5>${inline(h[1])}</h5>`); else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    close(); return out.join('');
  }).join('');
}

const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`; };
const fact = (k, v, wide) => `<div class="fact${wide ? ' wide' : ''}"><div class="k">${k}</div><div class="v">${v}</div></div>`;
const stepsHtml = (steps) => steps?.length ? `<h4>25 bước gần nhất</h4><ol class="tl">${steps.map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol>` : '';
const reportHtml = (t) => t ? `<h4>Báo cáo cuối</h4><div class="md">${md(t)}</div>` : '<h4>Báo cáo cuối</h4><p class="sub">Chưa có báo cáo.</p>';
const ctxBar = (c, color) => { const p = Math.min(100, c / 2000); return `<div class="ctx" style="margin-top:6px"><i style="width:${p}%;background:${p >= 60 ? 'var(--warning)' : color}"></i></div>`; };

function agentView(a, now) {
  const f = fam(a.model), run = a.status === 'running', end = run ? now : Date.parse(a.lastAt);
  const facts = [fact('Bắt đầu', clock(a.startedAt)), fact('Kết thúc', run ? 'đang chạy' : clock(a.lastAt)), fact('Thời lượng', dur(end - Date.parse(a.startedAt))),
    fact('Số bước', a.toolCalls), fact('Token đọc lại', fmt(a.readTokens || 0)), fact('Token viết', fmt(a.outTokens)),
    fact('Ngữ cảnh', `${fmt(a.context)} / 200K${ctxBar(a.context, MODELS[f])}`, true)].join('');
  const warn = a.warnings?.length ? `<h4>Cảnh báo</h4><div class="dr-warn">${a.warnings.map((w) => `<div>⚠ ${esc(w.t)}</div>`).join('')}</div>` : '';
  return { color: MODELS[f], title: a.description, chip: role(a.agentType), meta: `${badge(a.status)}<span class="model">${sw(f)}${esc((a.model || '').replace('claude-', ''))}</span>`,
    body: `<div class="facts">${facts}</div>${warn}${reportHtml(a.lastText)}${stepsHtml(a.steps)}` };
}

function sessionView(s, st) {
  const [cls, label] = SESSION_STATUS[s.status] || SESSION_STATUS.idle, f = fam(s.model);
  const facts = [fact('Lần cuối', s.lastAt ? clock(s.lastAt) : '?'), fact('Ngữ cảnh', `${fmt(s.context)} / 200K${ctxBar(s.context, MODELS[f])}`),
    fact('Mức dùng giới hạn', usageLine(st.usage, s.id), true)].join('');
  return { color: MODELS[f], title: s.title || 'Phiên ' + s.id.slice(0, 8), chip: 'Phiên chính', meta: `<span class="badge ${cls}">${label}</span><span class="model">${sw(f)}${esc((s.model || '').replace('claude-', ''))}</span>`,
    body: `<div class="facts">${facts}</div>${s.prompt ? `<h4>Yêu cầu gần nhất</h4><div class="md"><p>${esc(s.prompt)}</p></div>` : ''}${reportHtml(s.lastText)}${stepsHtml(s.steps)}` };
}

function closeReport() { drawerId = null; drawerHtml = ''; $('drawer').hidden = true; $('drawerShade').hidden = true; }
function openReport(id) { drawerId = id; drawerHtml = ''; $('drawer').hidden = false; $('drawerShade').hidden = false; refreshDrawer(); $('drawer').querySelector('.dr-body')?.scrollTo(0, 0); }

function refreshDrawer() {
  if (!drawerId || !last) return;
  const a = last.agents.find((x) => x.id === drawerId), s = !a && (last.sessions || []).find((x) => x.id === drawerId);
  if (!a && !s) { $('drawer').innerHTML = '<div class="dr-body"><p class="sub">Không còn dữ liệu cho mục này.</p></div>'; return; }
  const v = a ? agentView(a, Date.parse(last.now)) : sessionView(s, last);
  const html = `<div class="dr-head" style="--c:${v.color}"><button class="dr-x" aria-label="Đóng">✕</button>
    <div class="row"><span class="chip" style="--c:${v.color}">${esc(v.chip)}</span>${v.meta}</div><h3>${esc(v.title)}</h3></div><div class="dr-body">${v.body}</div>`;
  if (html === drawerHtml) return;
  const body = $('drawer').querySelector('.dr-body'), top = body ? body.scrollTop : 0;
  drawerHtml = html; $('drawer').innerHTML = html;
  $('drawer').querySelector('.dr-body').scrollTop = top;
}

$('drawer').addEventListener('click', (e) => { if (e.target.closest('.dr-x')) closeReport(); });
$('drawerShade').addEventListener('click', closeReport);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawerId) closeReport(); });
