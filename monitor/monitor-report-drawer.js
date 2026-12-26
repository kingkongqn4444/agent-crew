// Right-side report drawer for an agent or a main session. Re-rendered on every state refresh, but the DOM is only
// touched when the HTML changed, and the scroll position is restored, so it does not flicker.
let drawerId = null, drawerHtml = '', drawerTab = 'log', drawerDetail = null; // detail: /api/agent, fetched only while open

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

const dur = (ms) => tr('dur', Math.max(0, Math.round(ms / 60000)));
const fact = (k, v, wide) => `<div class="fact${wide ? ' wide' : ''}"><div class="k">${k}</div><div class="v">${v}</div></div>`;
const stepsHtml = (steps) => steps?.length ? `<h4>${tr('last25')}</h4><ol class="tl">${steps.map((s) => `<li><span>${clock(s.at)}</span>${esc(s.text)}</li>`).join('')}</ol>` : '';
const reportHtml = (t) => `<h4>${tr('finalReport')}</h4>` + (t ? `<div class="md">${md(t)}</div>` : `<p class="sub">${tr('noReport')}</p>`);
const ctxBar = (c, color) => { const p = Math.min(100, c / 2000); return `<div class="ctx" style="margin-top:6px"><i style="width:${p}%;background:${p >= 60 ? 'var(--warning)' : color}"></i></div>`; };

/** The plan unit an agent worked on, and the step list to label its log with. */
function unitOf(id) {
  return (last.runs || []).flatMap((r) => r.units).find((u) => u.attempts.some((t) => t.id === id));
}
function stepsOf(unit, detail) {
  if (unit?.agentId === detail.id) return unit.steps;
  return (detail.progress?.states || []).map((state, i) => ({ state, text: unit?.steps.length === detail.progress.total ? unit.steps[i].text : '' }));
}

function factsHtml(a, now) {
  const f = fam(a.model), run = live(a), end = run ? now : Date.parse(a.lastAt);
  const facts = [fact(tr('started'), clock(a.startedAt)), fact(tr('ended'), run ? tr('st.' + a.status) : clock(a.lastAt)), fact(tr('duration'), dur(end - Date.parse(a.startedAt))),
    fact(tr('Steps'), a.toolCalls), fact(tr('tokRead'), fmt(a.readTokens || 0)), fact(tr('tokOut'), fmt(a.outTokens)),
    fact(tr('Ctx'), `${fmt(a.context)} / 200K${ctxBar(a.context, MODELS[f])}`, true)].join('');
  const warn = a.warnings?.length ? `<h4>${tr('warnings')}</h4><div class="dr-warn">${a.warnings.map((w) => `<div>⚠ ${esc(wt(w))}</div>`).join('')}</div>` : '';
  return `${warn}<div class="facts">${facts}</div>`;
}

function tabBody(a, unit, now) {
  const d = drawerDetail?.id === a.id ? drawerDetail : null;
  if (!d) return `<p class="sub">${tr('log.loading')}</p>`;
  if (drawerTab === 'brief') return d.brief ? `<div class="md">${md(d.brief)}</div>` : `<p class="sub">${tr('log.noBrief')}</p>`;
  if (drawerTab === 'report') return (d.report ? `<div class="md">${md(d.report)}</div>` : `<p class="sub">${tr('noReport')}</p>`) + factsHtml(a, now);
  if (drawerTab === 'raw') return `${stepsHtml(a.steps)}<pre class="raw">${esc(JSON.stringify(d.actions, null, 1))}</pre>`;
  return logHtml(d, stepsOf(unit, d));
}

function agentView(a, now) {
  const f = fam(a.model), unit = unitOf(a.id);
  const tries = unit?.attempts.length > 1 ? `<div class="tries"><span>${tr('log.attempts')}</span>${unit.attempts.map((t, i) => `<button class="try${t.id === a.id ? ' on' : ''}" data-open="${esc(t.id)}">${tr('rr.attempt', i + 1)}: ${tr('st.' + t.status)}</button>`).join('')}</div>` : '';
  const tabs = ['log', 'brief', 'report', 'raw'].map((t) => `<button class="tab${drawerTab === t ? ' on' : ''}${t === 'raw' ? ' rawtab' : ''}" data-tab="${t}" aria-pressed="${drawerTab === t}">${tr('log.' + t)}</button>`).join('');
  return { color: MODELS[f], title: a.description, chip: role(a.agentType), meta: `${badge(a.status)}<span class="model">${sw(f)}${esc((a.model || '').replace('claude-', ''))}</span>`,
    body: `${live(a) ? `<p class="nowline">${esc(nowText(a))}</p>` : ''}${tries}<div class="tabs">${tabs}</div>${tabBody(a, unit, now)}` };
}

function sessionView(s, st) {
  const [cls, label] = sessStatus(s.status), f = fam(s.model);
  const facts = [fact(tr('lastAt'), s.lastAt ? clock(s.lastAt) : '?'), fact(tr('Ctx'), `${fmt(s.context)} / 200K${ctxBar(s.context, MODELS[f])}`),
    fact(tr('limitUse'), usageLine(st.usage, s.id), true)].join('');
  return { color: MODELS[f], title: s.title || tr('session', s.id.slice(0, 8)), chip: tr('mainSession'), meta: `<span class="badge ${cls}">${label}</span><span class="model">${sw(f)}${esc((s.model || '').replace('claude-', ''))}</span>`,
    body: `<div class="facts">${facts}</div>${s.prompt ? `<h4>${tr('lastPrompt')}</h4><div class="md"><p>${esc(s.prompt)}</p></div>` : ''}${reportHtml(s.lastText)}${stepsHtml(s.steps)}` };
}

function closeReport() { drawerId = null; drawerHtml = ''; drawerDetail = null; $('drawer').hidden = true; $('drawerShade').hidden = true; }
function openReport(id) { drawerId = id; drawerHtml = ''; drawerTab = 'log'; $('drawer').hidden = false; $('drawerShade').hidden = false; refreshDrawer(); $('drawer').querySelector('.dr-body')?.scrollTo(0, 0); }

async function loadDetail(id) {
  try {
    const res = await fetch(`/api/agent?id=${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const data = await res.json();
    if (drawerId === id) { drawerDetail = data; paintDrawer(); }
  } catch { /* the health pill already says the server is unreachable */ }
}

function refreshDrawer() {
  if (drawerId && last?.agents.some((x) => x.id === drawerId)) loadDetail(drawerId);
  paintDrawer();
}

function paintDrawer() {
  if (!drawerId || !last) return;
  const a = last.agents.find((x) => x.id === drawerId), s = !a && (last.sessions || []).find((x) => x.id === drawerId);
  if (!a && !s) { $('drawer').innerHTML = `<div class="dr-body"><p class="sub">${tr('gone')}</p></div>`; return; }
  const v = a ? agentView(a, Date.parse(last.now)) : sessionView(s, last);
  const html = `<div class="dr-head" style="--c:${v.color}"><button class="dr-x" aria-label="${tr('close')}">✕</button>
    <div class="row"><span class="chip" style="--c:${v.color}">${esc(v.chip)}</span>${v.meta}</div><h3>${esc(v.title)}</h3></div><div class="dr-body">${v.body}</div>`;
  if (html === drawerHtml) return;
  const body = $('drawer').querySelector('.dr-body'), top = body ? body.scrollTop : 0;
  drawerHtml = html; $('drawer').innerHTML = html;
  $('drawer').querySelector('.dr-body').scrollTop = top;
}

$('drawer').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]'), jump = e.target.closest('[data-jump]');
  if (e.target.closest('.dr-x')) closeReport();
  else if (tab) { drawerTab = tab.dataset.tab === 'raw' && drawerTab === 'raw' ? 'log' : tab.dataset.tab; paintDrawer(); }
  else if (jump) $(jump.dataset.jump)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});
$('drawerShade').addEventListener('click', closeReport);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawerId) closeReport(); });
