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
  : Array.isArray(c) ? c.map((p) => p.type === 'text' ? p.text || '' : '').join('') : '';
const imagesOf = (c) => Array.isArray(c) ? c.filter((p) => p.type === 'image') : [];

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

/** Warnings as { k: rule key, t: Vietnamese text }; empty when the agent ran clean. */
export function wasteWarnings({ peakContext, toolCalls, lastText, acc }) {
  const out = [];
  const add = (k, t) => out.push({ k, t });
  if (peakContext > LIMITS.context && !/handoff|bàn giao/i.test(lastText))
    add('ctx', `ngữ cảnh ${Math.round(peakContext / 1000)}K > 100K mà chưa bàn giao`);
  if (toolCalls > LIMITS.steps) add('steps', `${toolCalls} bước > ${LIMITS.steps}: chia nhỏ việc`);
  if (acc.bigResults >= LIMITS.bigResults)
    add('output', `${acc.bigResults} kết quả lệnh dài (lớn nhất ${Math.round(acc.worstLen / 1000)}K ký tự, ${acc.worstTool}): dùng quiet-run.sh / grep`);
  if (acc.bigImages >= LIMITS.bigImages) add('image', `${acc.bigImages} ảnh cỡ lớn: dùng peek-image.sh`);
  return out;
}
