// Waste detection for one agent transcript: the habits that inflate context re-reads (the main token cost).
// summarize() feeds every user row to scanToolResults() and calls wasteWarnings() once at the end.
export const LIMITS = {
  context: 100_000,      // hand off before this
  steps: 60,             // one agent = one unit of at most ~60 tool calls
  resultChars: 10_000,   // ~2.5K tokens: a tool result this big should have gone through quiet-run / grep
  imageChars: 250_000,   // base64 length of a full-size image; peek-image previews stay far below
  bigResults: 3,         // one big read is normal; a habit starts at 3
  bigImages: 2,
};


const textOf = (c) => typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((p) => p?.type === 'text' ? p.text || '' : '').join('') : '';
const imagesOf = (c) => Array.isArray(c) ? c.filter((p) => p?.type === 'image') : [];

/** Collects oversized tool results and full-size images from one user row into `acc`. */
export function scanToolResults(parts, toolNames, acc) {
  for (const p of parts) {
    if (p.type !== 'tool_result') continue;
    const name = toolNames.get(p.tool_use_id) || 'tool';
    const len = textOf(p.content).length;
    if (len > LIMITS.resultChars) { acc.bigResults++; if (len > acc.worstLen) { acc.worstLen = len; acc.worstTool = name; } }
    for (const img of imagesOf(p.content)) if ((img.source?.data || '').length > LIMITS.imageChars) acc.bigImages++;
  }
  for (const img of imagesOf(parts)) if ((img.source?.data || '').length > LIMITS.imageChars) acc.bigImages++;
}

/** Warnings as { k: rule key, t: English text, ...numbers the dashboard uses to word it in its own language }; empty when clean. */
export function wasteWarnings({ peakContext, toolCalls, lastText, acc }) {
  const out = [];
  const add = (k, t, v) => out.push({ k, t, ...v });
  if (peakContext > LIMITS.context && !/handoff|bàn giao/i.test(lastText))
    add('ctx', `context ${Math.round(peakContext / 1000)}K > 100K with no handoff`, { n: Math.round(peakContext / 1000) });
  if (toolCalls > LIMITS.steps) add('steps', `${toolCalls} steps > ${LIMITS.steps}: split the work`, { n: toolCalls, max: LIMITS.steps });
  if (acc.bigResults >= LIMITS.bigResults)
    add('output', `${acc.bigResults} long command outputs (largest ${Math.round(acc.worstLen / 1000)}K chars, ${acc.worstTool}): use quiet-run.sh / grep`,
      { n: acc.bigResults, len: Math.round(acc.worstLen / 1000), tool: acc.worstTool });
  if (acc.bigImages >= LIMITS.bigImages) add('image', `${acc.bigImages} large images: use peek-image.sh`, { n: acc.bigImages });
  return out;
}
