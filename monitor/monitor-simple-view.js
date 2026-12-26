// Simple view (the default): one column that answers "how far are we, what is happening, does anything need me?".
// One line per unit; only running and stuck units start open. Everything else lives in the detailed view (header switch).
// Loaded after monitor-run-report.js; uses its nowText and monitor.js helpers.
const VIEWS = ['simple', 'full'];
let pageView = (() => {
  const q = new URLSearchParams(location.search).get('view');
  let saved = null; try { saved = localStorage.getItem('crew-view'); } catch { /* storage blocked */ }
  return VIEWS.includes(q) ? q : VIEWS.includes(saved) ? saved : 'simple';
})();
let simpleKey = '';
const unitOpen = new Map(); // "<run>/<unit>" -> true|false once the user clicked; otherwise the state decides

/** The five plain groups a newcomer needs, from the exact unit state and its steps. */
function groupOf(u) {
  if (u.state === 'blocked' || u.state === 'stopped') return 'need';
  if (u.state === 'verified') return 'ok';
  if (['running', 'quiet', 'started'].includes(u.state)) return 'doing';
  if (u.steps.some((s) => s.state === 'failed')) return 'need';
  return u.state === 'waiting' ? 'todo' : 'said'; // said: the agent (or a person) says done, nothing proves it
}
const GROUP_ICO = { need: '!', doing: '▶', said: '✓', ok: '✓✓', todo: '○' };

/** [tone, sentence] for the top of the page: problems first, then work in progress. */
function headline(run, groups) {
  const n = (g) => groups.filter((x) => x === g).length, total = groups.length;
  if (n('need')) return ['need', tr('sv.need', n('need'))];
  if (n('doing')) return ['doing', tr('sv.doing', n('doing'))];
  if (n('ok') === total) return ['ok', tr('sv.allOk')];
  if (n('ok') + n('said') === total) return ['said', tr('sv.allSaid')];
  if (n('todo') === total) return run.preflight.state === 'fail' ? ['need', tr('sv.planBad', run.preflight.errors.length)] : ['todo', tr('sv.ready')];
  return ['todo', tr('sv.paused')];
}

const plain = (t) => esc(String(t).replace(/`/g, ''));

/** What a newcomer can use: which tasks come first (by name), the recorded proof, the estimate before launch. */
function simpleMeta(run, u) {
  const first = u.depends.map((d) => run.units.find((x) => x.n === d)?.name).filter(Boolean), e = u.estimate;
  return [first.length && u.state === 'waiting' && `${tr('sv.after')}: ${plain(first.join(', '))}`, u.gate && u.state === 'verified' && `${tr('rr.gate')}: ${plain(u.gate)}`,
    e && u.state === 'waiting' && esc(tr('estimate', fmt(e.readTokens), e.toolCalls, e.n, tr('scope.' + e.scope)))].filter(Boolean).join('<br>');
}

function simpleUnit(run, u, agent) {
  const g = groupOf(u), key = `${run.id}/${u.n}`, isOpen = unitOpen.get(key) ?? (g === 'doing' || g === 'need');
  const done = u.steps.filter((s) => s.state === 'done' || s.state === 'verified').length;
  const failed = u.steps.find((s) => s.state === 'failed');
  const why = g !== 'need' ? '' : u.blocked || failed?.note || (u.state === 'stopped' ? tr('sv.stoppedWhy') : '');
  const steps = u.steps.map((s) => `<li class="s-${s.state}" title="${esc(tr('s.' + s.state))}"><span aria-label="${esc(tr('s.' + s.state))}">${STEP_ICO[s.state]}</span>${plain(s.text)}</li>`).join('');
  const meta = simpleMeta(run, u);
  return `<li class="su g-${g}">
    <button class="su-head" data-unit="${esc(key)}" aria-expanded="${isOpen}"><span class="su-ico">${GROUP_ICO[g]}</span>
      <span class="su-name">${plain(u.name)}</span><span class="su-word">${tr('sv.g.' + g)}</span><span class="su-n">${tr('sv.steps', done, u.steps.length)}</span><span class="su-arrow">${isOpen ? '▾' : '▸'}</span></button>
    ${agent && live(agent) ? `<p class="su-line">${esc(nowText(agent))}</p>` : ''}${why ? `<p class="su-line why">${plain(why)}</p>` : ''}
    ${isOpen ? `<div class="su-body"><ol>${steps}</ol>${meta ? `<p class="sub">${meta}</p>` : ''}${u.agentId ? `<button class="try" data-open="${esc(u.agentId)}">${tr('sv.log')}</button>` : ''}</div>` : ''}
  </li>`;
}

function simpleRun(st, run) {
  const byId = new Map(st.agents.map((a) => [a.id, a])), groups = run.units.map(groupOf), total = groups.length;
  const [tone, text] = headline(run, groups), n = (g) => groups.filter((x) => x === g).length;
  const pct = (k) => `${(100 * k) / total}%`;
  return `<h2 class="sv-title">${plain(run.title)}</h2><p class="sub">${tr('sv.project')}: ${esc(run.project)}</p>
    <div class="sv-now t-${tone}"><b>${text}</b>
      <div class="sv-bar" role="img" aria-label="${esc(tr('sv.count', n('ok'), n('said'), total))}"><i class="ok" style="width:${pct(n('ok'))}"></i><i class="said" style="width:${pct(n('said'))}"></i></div>
      <span class="sub">${tr('sv.count', n('ok'), n('said'), total)}</span>
      ${run.preflight.state === 'fail' && n('todo') === total ? `<ul>${run.preflight.errors.slice(0, 4).map((e) => `<li>${plain(e)}</li>`).join('')}</ul>` : ''}</div>
    <ol class="sv-units">${run.units.map((u) => simpleUnit(run, u, byId.get(u.agentId))).join('')}</ol>`;
}

function simpleHtml(st, run) {
  const inRun = new Set(run ? run.units.flatMap((u) => u.attempts.map((t) => t.id)) : []);
  const others = st.agents.filter((a) => live(a) && !inRun.has(a.id));
  const more = others.length ? `<section class="sv-others"><h3>${tr('sv.others', others.length)}</h3>${others.slice(0, 5).map((a) =>
    `<button class="sv-agent" data-open="${esc(a.id)}"><b>${plain(a.description)}</b><span>${esc(a.project || '')} · ${esc(nowText(a))}</span></button>`).join('')}</section>` : '';
  const empty = `<h2 class="sv-title">${tr('sv.emptyTitle')}</h2><ol class="sv-how"><li>${tr('sv.how1')}</li><li>${tr('sv.how2')}</li><li>${tr('sv.how3')}</li></ol>`;
  const legend = Object.keys(GROUP_ICO).map((g) => `<li class="g-${g}"><span class="su-ico">${GROUP_ICO[g]}</span><b>${tr('sv.g.' + g)}</b> ${tr('sv.l.' + g)}</li>`).join('');
  return `${run ? simpleRun(st, run) : empty}${more}${run ? `<div class="sv-legend"><button data-unit="legend" aria-expanded="${!!unitOpen.get('legend')}">${tr('sv.legend')}</button>${unitOpen.get('legend') ? `<ul>${legend}</ul>` : ''}</div>` : ''}`;
}

/** Draws the simple page; like the report, the DOM is touched only when its HTML changed. */
function renderSimple(st) {
  const runs = st.runs || [], run = runs.find((r) => r.id === view.run) || runs.find((r) => r.id === st.runId) || runs[0];
  const pick = runs.length < 2 ? '' : `<label class="sv-pick"><span>${tr('sv.pick')}</span><select id="svPick">${runs.map((r) =>
    `<option value="${r.id}"${r.id === run.id ? ' selected' : ''}>${esc(r.project)} · ${esc(r.title)}</option>`).join('')}</select></label>`;
  if (pick !== $('svTop').dataset.key) { $('svTop').dataset.key = pick; $('svTop').innerHTML = pick; }
  const html = simpleHtml(st, run);
  if (html === simpleKey) return;
  const focused = document.activeElement?.dataset?.unit;
  simpleKey = html; $('svBody').innerHTML = html;
  if (focused) [...$('svBody').querySelectorAll('[data-unit]')].find((b) => b.dataset.unit === focused)?.focus();
}

function paintView() {
  document.body.dataset.view = pageView;
  document.querySelectorAll('#viewMode button').forEach((b) => { b.classList.toggle('on', b.dataset.view === pageView); b.setAttribute('aria-pressed', b.dataset.view === pageView); });
}
$('viewMode').addEventListener('click', (e) => {
  const next = e.target.closest('button')?.dataset.view;
  if (!VIEWS.includes(next)) return;
  pageView = next; try { localStorage.setItem('crew-view', next); } catch { /* storage blocked */ }
  paintView(); scrollTo(0, 0); render();
});
$('simple').addEventListener('change', (e) => { if (e.target.id === 'svPick') { view.run = e.target.value; render(); } });
$('simple').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unit]'); if (!b) return;
  unitOpen.set(b.dataset.unit, b.getAttribute('aria-expanded') !== 'true'); render();
});
paintView();
