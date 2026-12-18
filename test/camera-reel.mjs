// node test/camera-reel.mjs chemin/vers/reel [translations.json]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { S, TRACK, buildTracks, maskDensity, clips, ref, detections, raster, compare } from './replay.mjs';

const flow = process.argv[3] && JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
// Rejouer le test historique à maintien fixe pour isoler l'effet des marges.
TRACK.adaptiveHold = false;
const modes = ['référence', 'pistes'];
if (flow) modes.push('pixels');
const stats = modes.map(mode => ({ mode, ms:0, frames:0, changed:0, area:0, checked:0,
  provisional:0, lostChecked:0, lostProvisional:0, pixels:0, improved:0, worst:0, best:0 }));
for (const clip of clips) {
  const rows = detections(clip);
  const entries = ref.filter(e => e.clip + '.json' === clip);
  assert.equal(entries.length, 5);
  assert.ok(entries.every(e => e.W === S.W && e.H === S.H && rows[e.frame]));
  if (flow) assert.equal(flow[clip].length, rows.length);
  let base, images;
  for (const stat of stats) {
    TRACK.camera = stat.mode !== 'référence';
    const start = performance.now();
    buildTracks(rows, stat.mode === 'pixels' ? flow[clip] : undefined);
    stat.ms += performance.now() - start;
    const counts = maskDensity().counts;
    if (!TRACK.camera) {
      base = counts;
      images = entries.map(e => raster(S.frames[e.frame]));
    } else {
      entries.forEach((e,i) => compare(images[i], raster(S.frames[e.frame]), e, stat));
    }
    let delta = 0;
    for (let j = 0; j < counts.length; j++) {
      stat.frames++;
      stat.area += counts[j];
      if (counts[j] !== base[j]) stat.changed++;
      delta += (base[j] - counts[j]) * 100 / 2304;
    }
    delta /= counts.length;
    if (delta > 0) stat.improved++;
    stat.best = Math.max(stat.best, delta);
    stat.worst = Math.min(stat.worst, delta);
  }
}
for (const stat of stats) stat.area *= 100 / stat.frames / 2304;
console.log(stats);
assert.equal(stats[1].pixels, 0, 'Perte de couverture dans une annotation avec la compensation active');
