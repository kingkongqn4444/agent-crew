// Simple view (the default): a board that answers "how far are we, what is happening, does anything need me?".
// One card per unit, in the column of its state; a card opens in place. Details live in the other view (header switch).
// Loaded after monitor-run-report.js and monitor-board-motion.js; uses nowText, kindOfTool and monitor.js helpers.
const VIEWS = ['simple', 'full'];
let pageView = (() => {
  const q = new URLSearchParams(location.search).get('view');
  let saved = null; try { saved = localStorage.getItem('crew-view'); } catch { /* storage blocked */ }
  return VIEWS.includes(q) ? q : VIEWS.includes(saved) ? saved : 'simple';
})();
let simpleKey = '', boardTab = 'run'; // 'run' = the picked plan, 'all' = every plan
const unitOpen = new Map(); // "<run>/<unit>" -> true once the user opened the card

/** The five plain groups a newcomer needs, from the exact unit state and its steps. */
function groupOf(u) {
  if (u.state === 'blocked' || u.state === 'stopped') return 'need';
  if (u.state === 'verified') return 'ok';
  if (['running', 'quiet', 'started'].includes(u.state)) return 'doing';
  if (u.steps.some((s) => s.state === 'failed')) return 'need';
  return u.state === 'waiting' ? 'todo' : 'said'; // said: the agent (or a person) says done, nothing proves it
}
const GROUP_ICO = { need: '!', doing: '', said: '✓', ok: '✓', todo: '' }; // drawn inside the state ring
const COLUMNS = ['need', 'todo', 'doing', 'done']; // "Needs you" is shown only when it has cards
const COLUMN_PREVIEW = 8; // cards per column with all plans, before "show more"
const colOf = (g) => (g === 'said' || g === 'ok' ? 'done' : g);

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

/** The short word for what a live agent does now, from the same data as nowText. */
function nowWord(a) {
  const p = a.pendingTool, prev = a.lastAction;
  const kind = a.status === 'quiet' ? 'quiet' : !p ? 'thinking' : prev && prev.target === p.target ? prev.kind : kindOfTool(p.name);
  const word = tr(`bd.k.${kind}`);
  return word === `bd.k.${kind}` ? tr('bd.k.other') : word;
}

/** State ring; its fill (--p) is the share of steps done while the unit is in progress. */
const ring = (g, pct) => `<span class="bd-ring g-${g}" role="img" aria-label="${esc(tr('sv.g.' + g))}"${pct === undefined ? '' : ` style="--p:${pct}%"`}>${GROUP_ICO[g]}</span>`;

/** One card. `all` = the board shows every plan, so the id names the project. */
function simpleUnit(run, u, agent, all) {
  const g = groupOf(u), key = `${run.id}/${u.n}`, isOpen = unitOpen.get(key) === true, busy = agent && live(agent);
  const done = u.steps.filter((s) => s.state === 'done' || s.state === 'verified').length;
  const failed = u.steps.find((s) => s.state === 'failed');
  const why = g !== 'need' ? '' : u.blocked || failed?.note || (u.state === 'stopped' ? tr('sv.stoppedWhy') : '') || failed?.text || tr('sv.l.need');
  const type = u.agent || agent?.agentType, kind = ROLES[(type || '').replace(/^crew:/, '')] || 'other';
  const word = busy ? nowWord(agent) : g === 'ok' ? tr('bd.checked') : g === 'said' ? tr('bd.unchecked') : '';
  return `<li class="bc g-${g}" data-card="${esc(key)}" data-col="${colOf(g)}">
    <button class="bc-head" data-unit="${esc(key)}" aria-expanded="${isOpen}">
      <span class="bc-id"${all ? ` title="${esc(run.title)}"` : ''}>${all ? `${esc(run.project)} ` : ''}U${u.n}</span><span class="bd-dot r-${kind}" aria-hidden="true"></span>
      <span class="bc-title">${ring(g, g === 'doing' ? Math.round((100 * done) / (u.steps.length || 1)) : undefined)}<span class="bc-name">${plain(u.name)}</span></span>
      ${why ? `<span class="bc-why">${plain(why)}</span>` : ''}
      <span class="bc-foot"><span class="bc-chip"><i class="bd-dot r-${kind}"></i>${esc(role(type))}</span>${u.steps.length ? `<span class="bc-n">${done}/${u.steps.length}</span>` : ''}<span class="bc-word">${word}</span></span></button>
    ${isOpen ? cardBody(run, u, agent, all) : ''}</li>`;
}

function cardBody(run, u, agent, all) {
  const steps = u.steps.map((s) => `<li class="s-${s.state}" title="${esc(tr('s.' + s.state))}"><span aria-label="${esc(tr('s.' + s.state))}">${STEP_ICO[s.state]}</span>${plain(s.text)}</li>`).join('');
  const meta = simpleMeta(run, u);
  return `<div class="bc-body">${all ? `<p class="sub">${plain(run.title)}</p>` : ''}${agent && live(agent) ? `<p class="bc-now">${esc(nowText(agent))}</p>` : ''}<ol class="bc-steps">${steps}</ol>${meta ? `<p class="sub">${meta}</p>` : ''}${u.agentId ? `<button class="try" data-open="${esc(u.agentId)}">${tr('sv.log')}</button>` : ''}</div>`;
}

/** The board's columns with their cards, in plan order. */
function boardColumns(runs) {
  const cards = runs.flatMap((run) => run.units.map((u) => ({ run, u, col: colOf(groupOf(u)) })));
  return COLUMNS.map((col) => ({ col, cards: cards.filter((c) => c.col === col) })).filter((c) => c.col !== 'need' || c.cards.length);
}

function boardHtml(st, runs, all) {
  const byId = new Map(st.agents.map((a) => [a.id, a]));
  return `<div class="bd">${boardColumns(runs).map(({ col, cards }) => `<section class="bd-col c-${col}" aria-label="${esc(tr('bd.' + col))}">
    <h3>${ring(col === 'done' ? 'ok' : col)}${tr('bd.' + col)} <span>${cards.length}</span></h3>
    ${cards.length ? `<ol>${(all && !view.more.has(`bd:${col}`) ? cards.slice(0, COLUMN_PREVIEW) : cards).map(({ run, u }) => simpleUnit(run, u, byId.get(u.agentId), all)).join('')}</ol>${all && cards.length > COLUMN_PREVIEW ? `<button class="more" data-more="bd:${col}">${view.more.has(`bd:${col}`) ? tr('less') : tr('more', cards.length - COLUMN_PREVIEW)}</button>` : ''}` : `<p class="bd-empty">${tr('bd.empty')}</p>`}</section>`).join('')}</div>`;
}

/** The headline sentence and its progress bar, one slim strip above the board. */
function stripHtml(shown, all) {
  const groups = shown.flatMap((r) => r.units.map(groupOf)), total = groups.length;
  const failed = shown.filter((r) => r.preflight.state === 'fail');
  const preflight = { state: failed.length ? 'fail' : 'ok', errors: failed.flatMap((r) => r.preflight.errors) };
  const [tone, text] = headline({ preflight }, groups), n = (g) => groups.filter((x) => x === g).length;
  const pct = (k) => `${(100 * k) / total}%`;
  return `<div class="sv-now t-${tone}">${all ? '' : `<h2 class="sv-title">${plain(shown[0].title)} <span class="sub">${tr('sv.project')}: ${esc(shown[0].project)}</span></h2>`}<b>${text}</b>
      <div class="sv-bar" role="img" aria-label="${esc(tr('sv.count', n('ok'), n('said'), total))}"><i class="ok" style="width:${pct(n('ok'))}"></i><i class="said" style="width:${pct(n('said'))}"></i></div>
      <span class="sub">${tr('sv.count', n('ok'), n('said'), total)}</span>
      ${preflight.state === 'fail' && n('todo') === total ? `<ul>${preflight.errors.slice(0, 4).map((e) => `<li>${plain(e)}</li>`).join('')}</ul>` : ''}</div>`;
}

function simpleHtml(st, run) {
  const all = boardTab === 'all', shown = !run ? [] : all ? st.runs : [run];
  const inRun = new Set(shown.flatMap((r) => r.units.flatMap((u) => u.attempts.map((t) => t.id))));
  const others = st.agents.filter((a) => live(a) && !inRun.has(a.id));
  const more = others.length ? `<section class="sv-others"><h3>${tr('sv.others', others.length)}</h3>${others.slice(0, 5).map((a) =>
    `<button class="sv-agent" data-open="${esc(a.id)}"><b>${plain(a.description)}</b><span>${esc(a.project || '')} · ${esc(nowText(a))}</span></button>`).join('')}</section>` : '';
  const empty = `<div class="sv-empty"><h2 class="sv-title">${tr('sv.emptyTitle')}</h2><ol class="sv-how"><li>${tr('sv.how1')}</li><li>${tr('sv.how2')}</li><li>${tr('sv.how3')}</li></ol></div>`;
  const legend = Object.keys(GROUP_ICO).map((g) => `<li>${ring(g)}<b>${tr('sv.g.' + g)}</b> ${tr('sv.l.' + g)}</li>`).join('');
  return `${run ? stripHtml(shown, all) + boardHtml(st, shown, all) : empty}${more}${run ? `<div class="sv-legend"><button data-unit="legend" aria-expanded="${!!unitOpen.get('legend')}">${tr('sv.legend')}</button>${unitOpen.get('legend') ? `<ul>${legend}</ul>` : ''}</div>` : ''}`;
}

/** Puts new HTML in `root` and gives the focus back to the same button. */
function swap(root, html) {
  const was = document.activeElement?.dataset || {};
  const attr = ['unit', 'tab', 'more', 'open'].find((k) => was[k] !== undefined), value = was[attr];
  root.innerHTML = html;
  if (attr) [...root.querySelectorAll(`[data-${attr}]`)].find((b) => b.dataset[attr] === value)?.focus();
}

/** Draws the simple page; like the report, the DOM is touched only when its HTML changed. */
function renderSimple(st) {
  const runs = st.runs || [], run = runs.find((r) => r.id === view.run) || runs.find((r) => r.id === st.runId) || runs[0];
  const tabs = !run ? '' : `<div class="bd-tabs">${[['run', 'bd.thisRun'], ['all', 'bd.allRuns']].map(([t, k]) =>
    `<button data-tab="${t}" aria-pressed="${boardTab === t}">${tr(k)}</button>`).join('')}</div>`;
  const pick = runs.length < 2 || boardTab === 'all' ? '' : `<label class="sv-pick"><span>${tr('sv.pick')}</span><select id="svPick">${runs.map((r) =>
    `<option value="${r.id}"${r.id === run.id ? ' selected' : ''}>${esc(r.project)} · ${esc(r.title)}</option>`).join('')}</select></label>`;
  if (tabs + pick !== $('svTop').dataset.key) { $('svTop').dataset.key = tabs + pick; swap($('svTop'), tabs + pick); }
  const html = simpleHtml(st, run);
  if (html === simpleKey) return;
  simpleKey = html;
  moveCards($('svBody'), `${LANG}|${boardTab === 'all' ? 'all' : run?.id}`, () => swap($('svBody'), html));
}

function paintView() {
  document.body.dataset.view = pageView;
  document.querySelectorAll('#viewMode button').forEach((b) => { b.classList.toggle('on', b.dataset.view === pageView); b.setAttribute('aria-pressed', b.dataset.view === pageView); });
}
$('viewMode').addEventListener('click', (e) => {
  const next = e.target.closest('button')?.dataset.view;
  if (!VIEWS.includes(next)) return;
  pageView = next; simpleKey = ''; resetMotion(); try { localStorage.setItem('crew-view', next); } catch { /* storage blocked */ }
  paintView(); scrollTo(0, 0); render();
});
$('simple').addEventListener('change', (e) => { if (e.target.id === 'svPick') { view.run = e.target.value; render(); } });
$('simple').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]')?.dataset.tab;
  if (tab) { boardTab = tab; render(); return; }
  const b = e.target.closest('[data-unit]'); if (!b) return;
  unitOpen.set(b.dataset.unit, b.getAttribute('aria-expanded') !== 'true'); render();
});
paintView();
