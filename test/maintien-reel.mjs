// node test/maintien-reel.mjs chemin/vers/reel
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { S, TRACK, buildTracks, maskDensity, clips, ref, detections, raster, compare } from './replay.mjs';

const stats = {
  frames: 0, tracks: 0, holds: {}, changed: 0, improved: 0, best: 0, before: 0, after: 0,
  masks: 0, removed: 0, peakGain: 0, denseGain: 0, denseFrames: 0,
  checked: 0, provisional: 0, lostChecked: 0, lostProvisional: 0, pixels: 0,
};
const extra = { checked: 0, lostChecked: 0, pixels: 0 };
const yuNet = {checked:0,lostChecked:0,pixels:0};
let exact = 0, denseExact = 0, maximum = 0;
const ms = [0, 0];
const scrfd = process.argv[3];
const samples = {};
function bounds(rect) {
  const r = rect.stable || rect;
  return [Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w)+1, Math.ceil(r.h)+1];
}
for (const clip of clips) {
  let high, odd;
  const rows = detections(clip, (cf, yu) => {
    odd = yu.map((boxes,j) => j % 2 ? boxes.filter(d => d[4] >= .55) : []);
    high = cf.whole.map((_, j) =>
      [...cf.s1920[j], ...cf.s1280[j], ...cf.all[j]].filter(d => d[4] >= .55));
  });
  const entries = ref.filter(e => e.clip + '.json' === clip);
  assert.equal(entries.length, 5);
  assert.ok(entries.every(e => e.W === S.W && e.H === S.H && rows[e.frame]));
  const run = adaptive => {
    TRACK.adaptiveHold = adaptive;
    const start = performance.now();
    buildTracks(rows);
    ms[Number(adaptive)] += performance.now() - start;
    return { frames: S.frames, counts: maskDensity().counts, tracks: S.tracks };
  };
  const base = run(false), current = run(true);
  assert.equal(base.tracks.length, current.tracks.length);
  for (const t of current.tracks) {
    const key = t.leading + '/' + t.trailing;
    stats.holds[key] = (stats.holds[key] || 0) + 1;
  }
  stats.tracks += S.tracks.length;
  stats.frames += rows.length;
  const dense = [...base.counts].sort((a,b) => b-a)[Math.ceil(rows.length/10)-1];
  let gain = 0;
  for (let j = 0; j < rows.length; j++) {
    const before = base.frames[j], after = current.frames[j];
    const delta = base.counts[j] - current.counts[j];
    stats.before += base.counts[j];
    stats.after += current.counts[j];
    stats.masks += before.length;
    stats.removed += before.length - after.length;
    if (delta) stats.changed++;
    gain += delta;
    if (base.counts[j] >= dense) {
      stats.denseGain += delta;
      stats.denseFrames++;
    }
    // Les rectangles restants doivent être identiques, stabilisation comprise.
    let k = 0;
    for (const r of before) {
      const kept = after[k];
      if (kept?.track.id !== r.track.id) {
        const first = r.track.dets.keys().next().value;
        assert.ok(j < first - 1 || j > r.track.lastIdx + 1);
        continue;
      }
      const a = r.stable || r, b = kept.stable || kept;
      assert.ok(a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);
      k++;
    }
    assert.equal(k, after.length);
    if (before.length === after.length) {
      extra.checked += high[j].length;
      yuNet.checked += odd[j].length;
      continue;
    }
    if (scrfd) {
      const ids = new Set(after.map(r => r.track.id));
      const removed = before.filter(r => !ids.has(r.track.id));
      const frames = samples[clip.slice(0, -5)] ??= {};
      frames[j] = [removed.map(bounds), after.map(bounds)];
    }
    const a = raster(before), b = raster(after);
    compare(a, b, {checked:true, faces:high[j]}, extra);
    compare(a, b, {checked:true, faces:odd[j]}, yuNet);
    let freed = 0;
    for (let i = 0; i < a.length; i++) freed += a[i] - b[i];
    const points = 100 * freed / a.length;
    exact += points;
    if (base.counts[j] >= dense) denseExact += points;
    maximum = Math.max(maximum, points);
  }
  for (const entry of entries) {
    compare(raster(base.frames[entry.frame]), raster(current.frames[entry.frame]), entry, stats);
  }
  if (gain > 0) stats.improved++;
  stats.best = Math.max(stats.best, gain * 100 / 2304 / rows.length);
  stats.peakGain += Math.max(...base.counts) - Math.max(...current.counts);
}
stats.before *= 100 / 2304 / stats.frames;
stats.after *= 100 / 2304 / stats.frames;
stats.denseGain *= 100 / 2304 / stats.denseFrames;
stats.peakGain *= 100 / 2304 / clips.length;
console.log({stats, extra, yuNet, ms, exact:exact/stats.frames,
  denseExact:denseExact/stats.denseFrames, maximum});
assert.equal(stats.pixels, 0, 'Recul dans les annotations');
assert.equal(extra.pixels, 0, 'Recul dans les détections complémentaires');
assert.equal(yuNet.pixels, 0, 'Recul dans les détections YuNet des images impaires');
assert.ok(stats.removed > 0 && stats.before > stats.after);
if (scrfd) {
  const script = fileURLToPath(new URL('./maintien-scrfd.py', import.meta.url));
  execFileSync('python', [script, process.argv[2], scrfd], {
    input: JSON.stringify(samples), stdio: ['pipe', 'inherit', 'inherit'],
  });
}
