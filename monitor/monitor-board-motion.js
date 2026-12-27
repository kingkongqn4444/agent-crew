// Board motion (FLIP): measure the cards, redraw, then animate each moved card from where it was to where it is.
// A card that changed column flies; one that only shifted slides. Loaded before monitor-simple-view.js.
const MOTION = { slide: 250, fly: 700 };
let motionContext = null; // language, tab and run of the last paint; a change means a new board, not a move
const resetMotion = () => { motionContext = null; };

/** Which cards move, and how. Both maps are "<run>/<unit>" -> { col, x, y }; a card that is new does not move. */
function cardMoves(before, after) {
  return [...after].flatMap(([key, now]) => {
    const old = before.get(key);
    if (!old) return [];
    const dx = old.x - now.x, dy = old.y - now.y, fly = old.col !== now.col || Boolean(old.flying); // flying: redrawn in mid-air
    if ((!fly || old.flying) && Math.abs(dx) < 1 && Math.abs(dy) < 1) return [];
    return [{ key, kind: fly ? 'fly' : 'slide', dx, dy, landed: fly && now.col === 'done' }];
  });
}

/** Keyframes and timing for one move; the last frame is always the card's real place. */
function motionFrames({ kind, dx, dy }) {
  const from = { transform: `translate(${dx}px, ${dy}px)` }, to = { transform: 'translate(0px, 0px)' };
  if (kind === 'slide') return { frames: [from, to], options: { duration: MOTION.slide, easing: 'ease-out' } };
  const lifted = { transform: `translate(${dx / 2}px, ${dy / 2}px) scale(1.05) rotate(2deg)` };
  return { frames: [from, lifted, to], options: { duration: MOTION.fly, easing: 'cubic-bezier(.45,.05,.25,1)' } };
}

function readCards(root) {
  const base = root.getBoundingClientRect();
  return new Map([...root.querySelectorAll('[data-card]')].map((el) => {
    const r = el.getBoundingClientRect();
    return [el.dataset.card, { el, col: el.dataset.col, flying: el.classList.contains('is-flying'), x: r.left - base.left, y: r.top - base.top }];
  }));
}

/** Runs `draw` (which replaces the cards) and animates what moved. Nothing moves on a first or different board. */
function moveCards(root, context, draw) {
  const before = motionContext === context && !matchMedia('(prefers-reduced-motion: reduce)').matches ? readCards(root) : null;
  draw();
  motionContext = context;
  if (!before) return;
  const after = readCards(root);
  for (const move of cardMoves(before, after)) {
    const { el } = after.get(move.key), { frames, options } = motionFrames(move);
    const marks = move.kind === 'fly' ? ['is-flying', ...(move.landed ? ['is-landing'] : [])] : [];
    if (marks.length) el.classList.add(...marks);
    const anim = el.animate(frames, options);
    anim.onfinish = anim.oncancel = () => { if (marks.length) el.classList.remove(...marks); };
  }
}
