// Token-saving scripts (quiet-run.sh, peek-image.sh) and the SessionStart reminder hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';

const tmp = tempDir();
const sh = (script, args, env = {}) => spawnSync('bash', [path.join(ROOT, script), ...args], { encoding: 'utf8', env: { ...process.env, AGENT_CREW_TMP: tmp, ...env } });
const has = (cmd) => spawnSync('bash', ['-c', `command -v ${cmd}`]).status === 0;

test('quiet-run prints only the tail, the exit code and the log path; the log keeps everything', () => {
  const r = sh('scripts/quiet-run.sh', ['-n', '3', '--', 'bash', '-c', 'for i in $(seq 1 200); do echo line$i; done']);
  assert.equal(r.status, 0);
  const out = r.stdout.trim().split('\n');
  assert.deepEqual(out.slice(0, 3), ['line198', 'line199', 'line200']);
  const m = out[3].match(/^\[exit 0\] full log: (\S+) \(200 lines\)$/);
  assert.ok(m, out[3]);
  assert.equal(fs.readFileSync(m[1], 'utf8').split('\n').filter(Boolean).length, 200);
  assert.ok(m[1].startsWith(tmp), 'log goes to AGENT_CREW_TMP');
});

test('quiet-run passes the command\'s exit code through', () => {
  const r = sh('scripts/quiet-run.sh', ['--', 'bash', '-c', 'echo boom; exit 7']);
  assert.equal(r.status, 7);
  assert.match(r.stdout, /\[exit 7\]/);
});

test('quiet-run -g also prints matching lines from the whole log', () => {
  const r = sh('scripts/quiet-run.sh', ['-n', '1', '-g', 'ERROR', '--', 'bash', '-c', 'echo ERROR early; for i in $(seq 1 50); do echo ok$i; done']);
  const [head] = r.stdout.split('---');
  assert.match(head, /ERROR early/);
  assert.match(r.stdout, /ok50/);
  assert.doesNotMatch(r.stdout, /ok49/);
});

/** A solid-colour RGB PNG of w x h, built by hand so the test needs no image tools. */
function png(file, w, h) {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
    len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 120)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  fs.writeFileSync(file, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
/** Width and height of a JPEG (first SOF marker). */
function jpegSize(file) {
  const b = fs.readFileSync(file);
  for (let i = 2; i < b.length;) { const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + len; }
  return null;
}

test('peek-image makes a small JPEG preview no larger than maxPx', { skip: !has('magick') && !has('sips') && 'needs ImageMagick or sips' }, () => {
  const src = path.join(tmp, 'big.png'); png(src, 1600, 900);
  const r = sh('scripts/peek-image.sh', [src, '400']);
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim();
  assert.ok(out.endsWith('.jpg') && fs.existsSync(out), out);
  const [w, h] = jpegSize(out);
  assert.equal(Math.max(w, h), 400);
  assert.ok(fs.statSync(out).size < fs.statSync(src).size);
});

test('peek-image can crop a region first', { skip: !has('magick') && 'needs ImageMagick' }, () => {
  const src = path.join(tmp, 'crop.png'); png(src, 1000, 1000);
  const out = sh('scripts/peek-image.sh', [src, '768', '200x100+10+10']).stdout.trim();
  assert.deepEqual(jpegSize(out), [200, 100]);
});

test('the SessionStart hook prints the routing reminder', () => {
  const r = sh('hooks/session-start.sh', []);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /crew:go/);
  assert.match(r.stdout, /≤ 60 tool calls/);
  assert.ok(r.stdout.trim().split('\n').length <= 6, 'stays short');
});

test('CREW_HOOK=off silences the hook', () => {
  const r = sh('hooks/session-start.sh', [], { CREW_HOOK: 'off' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('every bundled script and hook module parses', () => {
  for (const dir of ['scripts', 'hooks', 'monitor']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.mjs'))) {
      const r = spawnSync(process.execPath, ['--check', path.join(ROOT, dir, f)], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${dir}/${f}: ${r.stderr}`);
    }
  }
});
