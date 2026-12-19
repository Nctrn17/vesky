// Vérification stricte de chaque rectangle peint et des rayons des coins.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const clip = process.argv[2];
assert.ok(['A', 'B'].includes(clip));
const suffix = process.argv.includes('--pc') ? '-pc' : '';
const read = (mode) => JSON.parse(readFileSync('test/rendu/' + clip + '-' + mode + suffix + '.json', 'utf8'));
const ref = read('ort'),
  simd = read('simd');
assert.equal(ref.rects.length, 1920);
assert.equal(simd.rects.length, 1920);
const sorted = (row) => JSON.stringify(row.map((box) => JSON.stringify(box)).sort());
const changes = [];
for (let i = 0; i < 1920; i++) {
  if (sorted(ref.rects[i]) !== sorted(simd.rects[i])) changes.push(i);
}
console.log({
  clip,
  secondsPerSecond: simd.time / 64,
  baseline: ref.time / 64,
  changedFrames: changes.length,
  first: changes.slice(0, 20),
});
if (changes.length) process.exitCode = 1;
