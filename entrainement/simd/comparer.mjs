import { engine, uncertain } from '../../turbo.js';
import * as ort from '../../vendor/ort/ort.wasm.min.mjs';
import { readFileSync as read } from 'node:fs';
import { execFileSync } from 'node:child_process';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmBinary = read('vendor/ort/ort-wasm-simd-threaded.wasm');
const run = await engine((f) =>
  read('test/rendu/' + (process.argv.includes('--fused') && f === 'net.wasm' ? 'fused.wasm' : f)),
);
const dense = process.argv.includes('--dense');
for (const [name, w, h] of [
  ['centerface', 640, 384],
  ['yunet', 1280, 736],
]) {
  if (process.argv.includes('--yunet') && name !== 'yunet') continue;
  const s = await ort.InferenceSession.create(read('models/' + name + '.onnx'));
  let old = 0,
    rechecks = 0,
    fast = 0,
    count = 0,
    flip = 0,
    peak = 0,
    nonfinite = 0;
  for (const vid of ['A', 'B']) {
    const rgb = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        'test/rendu/' + vid + '.mp4',
        '-vf',
        'fps=' +
          (dense ? '1' : '1/8') +
          ',scale=' +
          w +
          ':' +
          (name === 'yunet' ? 720 : h) +
          ',pad=' +
          w +
          ':' +
          h +
          ':0:0',
        '-pix_fmt',
        name === 'yunet' ? 'bgr24' : 'rgb24',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 200000000 },
    );
    if (rgb.length !== (dense ? 64 : 8) * 3 * w * h) throw Error('Nombre d’images inattendu');
    for (let offset = 0; offset < rgb.length; offset += 3 * w * h) {
      const n = w * h,
        x = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[i + n * k] = rgb[offset + i * 3 + k];
      let t = performance.now();
      const a = await s.run(
        { [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) },
        s.outputNames.filter((k) => k !== '540'),
      );
      const mid = performance.now();
      let b = run(name, x, h, w);
      if (!process.argv.includes('--raw') && uncertain(name, b)) {
        rechecks++;
        b = await s.run(
          { [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) },
          s.outputNames.filter((k) => k !== '540'),
        );
      }
      old += mid - t;
      fast += performance.now() - mid;
      count++;
      for (const k of Object.keys(b)) {
        const p = a[k].data,
          q = b[k].data;
        for (let i = 0; i < p.length; i++) {
          if (!Number.isFinite(q[i])) nonfinite++;
          peak = Math.max(peak, Math.abs(p[i] - q[i]));
          if (k === '537' && p[i] > 0.1 !== q[i] > 0.1) flip++;
          if (k.startsWith('cls_')) {
            const obj = k.replace('cls', 'obj');
            for (const threshold of [0.15, 0.2, 0.3])
              if (p[i] * a[obj].data[i] >= threshold ** 2 !== q[i] * b[obj].data[i] >= threshold ** 2) {
                flip++;
                console.log({
                  vid,
                  frame: offset / (3 * n),
                  k,
                  i,
                  threshold,
                  reference: Math.sqrt(p[i] * a[obj].data[i]),
                  candidate: Math.sqrt(q[i] * b[obj].data[i]),
                });
              }
          }
        }
      }
    }
  }
  console.log({ rechecks });
  if (nonfinite || flip || peak > 1e-4) process.exitCode = 1;
  console.log({ name, count, ref: old / count, simd: fast / count, peak, flip, nonfinite });
}
