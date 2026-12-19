// Vérifier les tenseurs remis aux deux modèles, y compris au seuil de nuit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../detector.js', import.meta.url), 'utf8');
const stub = `const ort = {
  env:{wasm:{}},
  Tensor:class {constructor(type, data) { this.data = data.slice(); }},
  InferenceSession:{create: async () => ({run:async feeds=>{
    snapshots.push(Object.values(feeds)[0].data);
    return new Proxy({}, {get:()=>({data:new Float32Array(4096)})});
  }})}
};
export const snapshots = [];`;
const moduleText = source.replace(/^import .*ort\.wasm\.min\.mjs';/m, stub);
const { createDetector, snapshots } = await import(
  'data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64')
);
let pixels;
globalThis.OffscreenCanvas = class {
  getContext() {
    return {
      fillRect() {},
      drawImage() {},
      getImageData() {
        return { data: pixels };
      },
    };
  }
};
const detect = await createDetector('');
for (const center of [false, true]) {
  for (const brightness of [0, 39, 40, 41, 150]) {
    const n = 64 * 32;
    pixels = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      if (!center && (i % 64 >= 57 || i >= 64 * 29)) continue;
      pixels.set(brightness ? [brightness - 3, brightness + 1, brightness + 2, 255] : [0, 0, 0, 255], 4 * i);
    }
    snapshots.length = 0;
    await (center ? detect.center : detect)({}, 57, 29, 640, 0.15);
    assert.equal(snapshots.length, brightness < 40 ? 2 : 1);
    for (const [pass, tensor] of snapshots.entries()) {
      const expected = new Float32Array(n * 3);
      for (let channel = 0; channel < 3; channel++)
        for (let i = 0; i < n; i++) {
          const value = pixels[4 * i + (center ? channel : 2 - channel)];
          expected[channel * n + i] = pass ? Math.floor(Math.sqrt(value / 255) * 255) : value;
        }
      assert.deepEqual(tensor, expected);
    }
  }
}
console.log('OK, plans RGB et BGR, marges noires et double passe de nuit');
