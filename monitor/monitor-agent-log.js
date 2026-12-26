// The readable log of one agent: actions grouped under their step, repeats folded, failures first.
// groupActions and lineTitle are pure; logHtml draws them inside the report drawer.
const LOG_ICO = { ok: '✓', fail: '✕', unknown: '?', running: '▶' };
const resultOf = (l) => (l.running ? 'running' : l.ok === false ? 'fail' : l.ok === null ? 'unknown' : 'ok');

/** [{ step, lines }]; step null = preparation. Reads and searches fold per step, the rest per target and result. */
function groupActions(actions, agentLive = false) {
  const groups = new Map();
  for (const a of actions || []) {
    const step = a.step ?? null, running = agentLive && !a.endAt && !a.abandoned;
    if (!groups.has(step)) groups.set(step, new Map());
    const lines = groups.get(step);
    const key = JSON.stringify([a.kind, a.kind === 'read' || a.kind === 'search' ? '' : a.target, a.ok, a.exitCode, running]);
    if (!lines.has(key)) lines.set(key, { kind: a.kind, ok: a.ok, exitCode: a.exitCode, running, count: 0, targets: [], labels: [], ms: 0 });
    const line = lines.get(key);
    line.count++;
    if (a.target && !line.targets.includes(a.target)) line.targets.push(a.target);
    if (a.label && !line.labels.includes(a.label)) line.labels.push(a.label);
    if (a.startAt && a.endAt) line.ms += Date.parse(a.endAt) - Date.parse(a.startAt);
  }
  return [...groups].sort(([a], [b]) => (a ?? 0) - (b ?? 0)).map(([step, lines]) => ({ step, lines: [...lines.values()] }));
}

/** "Ran tests: failed, code 1 (42 seconds)". A missing result is said to be unknown, never passed. */
function lineTitle(l) {
  const name = l.kind === 'read' ? tr('act.read', l.targets.length) : l.kind === 'search' ? tr('act.search', l.count)
    : l.kind === 'edit' ? tr('act.edit', short(l.targets[0])) : tr('act.' + l.kind);
  const state = resultOf(l);
  const word = state === 'fail' ? tr('res.fail') + (l.exitCode != null ? `, ${tr('res.code', l.exitCode)}` : '')
    : state === 'unknown' ? tr('res.unknown') : state === 'running' ? tr('res.running') : l.kind === 'test' ? tr('res.ok') : '';
  const times = l.count > 1 && l.kind !== 'read' && l.kind !== 'search' ? ` ${tr('times', l.count)}` : '';
  const spent = (l.kind === 'test' || l.kind === 'command') && l.ms >= 1000 ? ` (${took(l.ms)})` : '';
  return `${name}${word ? `: ${word}` : ''}${times}${spent}`;
}

function logLine(l, anchor) {
  const raw = l.kind === 'edit' ? '' : l.targets.map((t) => (l.kind === 'read' ? short(t) : t)).join(l.kind === 'read' ? ', ' : ' · ');
  return `<li class="ln ln-${resultOf(l)}"${anchor ? ` id="${anchor}"` : ''}><div class="ln-t"><span>${LOG_ICO[resultOf(l)]}</span>${esc(lineTitle(l))}</div>
    ${l.labels.length ? `<div class="ln-s">${esc(l.labels.join(' · '))}</div>` : ''}${raw ? `<code class="ln-raw">${esc(raw)}</code>` : ''}</li>`;
}

/** `steps` = [{ text, state }] of the plan when the agent belongs to a unit, else bare states. */
function logHtml(detail, steps) {
  const groups = groupActions(detail.actions, detail.status === 'running' || detail.status === 'quiet');
  if (!groups.length) return `<p class="sub">${tr('log.empty')}</p>`;
  const failed = [];
  const body = groups.map(({ step, lines }) => {
    const s = step === null ? null : steps[step - 1];
    const head = step === null ? tr('log.prep') : `${tr('log.step', step)}${s?.text ? `: ${esc(s.text)}` : ''}`;
    const word = s ? `<span class="s-word s-${s.state}">${STEP_ICO[s.state]} ${tr('s.' + s.state)}</span>` : '';
    return `<section class="lg"><h4>${head}${word}</h4><ul>${lines.map((l) => {
      if (l.ok !== false) return logLine(l);
      failed.push(l);
      return logLine(l, `fail-${failed.length}`);
    }).join('')}</ul></section>`;
  }).join('');
  const jumps = failed.length ? `<div class="fails"><b>✕ ${tr('log.failures', failed.length)}</b>${failed.map((l, i) => `<button data-jump="fail-${i + 1}">${esc(lineTitle(l))} <span>${esc(l.labels[0] || short(l.targets[0]))}</span> ↓</button>`).join('')}</div>` : '';
  return jumps + body;
}
