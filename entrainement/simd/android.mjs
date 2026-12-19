// node entrainement/simd/android.mjs A simd   ou   B ort
// Uniquement les montages publics de ce banc. Aucun accès à la galerie Android.
import { readFileSync as read, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { startChrome } from '../../test/chrome-local.mjs';

const [, , clip, mode] = process.argv;
const desktop = process.argv.includes('--pc');
if (!['A', 'B'].includes(clip) || !['ort', 'simd'].includes(mode)) throw Error('A ou B, puis ort ou simd');
const file = 'test/rendu/' + clip + '.mp4';
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 8000 });
function thermal() {
  const match = adb('shell', 'dumpsys thermalservice').match(/Thermal Status: (\d+)/);
  if (!match) throw Error('État thermique inconnu');
  return Number(match[1]);
}
if (!desktop && thermal() >= 2) throw Error('Laisser refroidir le téléphone avant le départ');
const root = 'dist/';
const csp = read(root + '_headers', 'utf8')
  .match(/Content-Security-Policy: (.+)/)[1]
  .trim();
const simd = ['net.wasm', 'net.bin', 'net.json'];
for (const path of [file, ...(mode === 'simd' ? simd.map((x) => 'test/rendu/' + x) : [])]) {
  if (!existsSync(path)) throw Error('Fichier absent ' + path);
}

async function bench(pc) {
  const $ = (id) => document.getElementById(id);
  const post = (data) =>
    fetch('/mesures', { method: 'POST', body: JSON.stringify(data) }).then((r) => r.text());
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let timer,
    stop = false,
    paused = 0,
    rest = 0,
    checking = false;
  try {
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    const blob = await (await fetch('/film.mp4')).blob();
    const limit = performance.now() + 30000;
    while (!window.vesky || $('file').disabled || !navigator.serviceWorker.controller) {
      if (performance.now() > limit) throw Error('Démarrage incomplet');
      await sleep(100);
    }
    const { S } = window.vesky;
    if (!pc && S.runners.length !== 4) throw Error('Comparaison prévue avec quatre fils');
    for (const runner of S.runners) {
      const detect = runner.detect.bind(runner);
      runner.detect = async (...args) => {
        while (paused && !stop) await sleep(150);
        if (stop) {
          args[0].close();
          throw Error('Interruption du banc');
        }
        return detect(...args);
      };
    }
    await post({ cut: true });
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'test.mp4', { type: 'video/mp4' }));
    $('file').files = dt.files;
    const start = performance.now();
    $('file').dispatchEvent(new Event('change'));
    timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const cmd = await post({ n: S.detectCount, elapsed: (performance.now() - start) / 1000 });
        if (cmd === 'pause' && !paused) paused = performance.now();
        if (cmd === 'ok' && paused) {
          rest += performance.now() - paused;
          paused = 0;
        }
        if (!['ok', 'pause'].includes(cmd)) stop = true;
      } catch {
        stop = true;
      } finally {
        checking = false;
      }
    }, 7500);
    while ($('s-review').hidden) {
      if (stop || performance.now() - start > 1000000 || !$('fatal').hidden || !$('homeError').hidden) {
        $('scanCancel').click();
        throw Error('Essai interrompu');
      }
      await sleep(50);
    }
    clearInterval(timer);
    const time = (performance.now() - start) / 1000;
    if (S.frames.length !== 1920 || S.raw.filter(Boolean).length !== 1920 || S.style !== 'noir')
      throw Error('Couverture ou style inattendu');
    await post({
      time,
      rest: rest / 1000,
      count: S.detectCount,
      seeks: S.seekFallbacks,
      masks: S.frames.reduce((sum,row)=>sum+row.length,0),
      tracks: S.tracks.length,
      rects: S.frames.map((row) =>
        row.map((b) => {
          const { x, y, w, h } = b.stable || b;
          return [Math.floor(x), Math.floor(y), Math.ceil(w) + 1, Math.ceil(h) + 1, b.corners || null];
        }),
      ),
    });
  } catch (e) {
    await post({ error: String(e) });
  } finally {
    clearInterval(timer);
    await caches.delete('vesky');
    await (await navigator.serviceWorker.getRegistration())?.unregister();
    await post({ done: true });
  }
}

function detector(source) {
  const start = source.indexOf('const session = await ort.');
  const end = source.indexOf('// Une toile', start);
  if (start < 0 || end < 0) throw Error('Adaptateur à réviser');
  return (
    "import { engine, uncertain } from './engine.mjs';\n" +
    source.slice(0, start) +
    source
      .slice(start, end)
      .replace('const session =', 'const original =')
      .replace('const centerSession =', 'const originalCenter =') +
    `
    const run=await engine(f=>fetch(base+f).then(r=>r.arrayBuffer()));
    const wrap=(name,reference)=>({run:(feeds,outputs)=>{
      const t=Object.values(feeds)[0];
      const out=run(name,t.data,t.dims[2],t.dims[3]);
      return uncertain(name,out)?reference.run(feeds,outputs):out;
    }});
    const session=wrap('yunet',original), centerSession=wrap('centerface',originalCenter);
  ` +
    source.slice(end)
  );
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
let cut = false,
  passed = false,
  finish,
  origin;
const done = new Promise((resolve) => {
  finish = resolve;
});
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end();
    const name = new URL(req.url, origin).pathname.slice(1) || 'index.html';
    if (name === 'mesures' && req.method === 'POST' && req.headers.origin === origin) {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 32000000) throw Error('Réponse trop longue');
      }
      const { rects, ...data } = JSON.parse(body);
      if (data.cut) cut = true;
      if (data.done) finish();
      if (rects?.length === 1920) {
        writeFileSync('test/rendu/' + clip + '-' + mode + (desktop ? '-pc' : '') + '.json', body);
        passed = true;
      }
      if ('n' in data) {
        const level = desktop ? 0 : thermal();
        console.log(data, level);
        return res.end(level >= 3 ? 'stop' : level === 2 ? 'pause' : 'ok');
      }
      console.log(data);
      return res.end('ok');
    }
    if (cut || !/^[a-zA-Z0-9._/-]+$/.test(name) || name.includes('..')) return res.writeHead(404).end();
    let data;
    if (name === 'film.mp4') data = read(file);
    else if (name === 'bench.js') data = '(' + bench.toString() + ')(' + desktop + ');';
    else if (mode === 'simd' && simd.includes(name)) data = read('test/rendu/' + name);
    else if (mode === 'simd' && name === 'engine.mjs') data = read('turbo.js');
    else data = read(root + name);
    if (name === 'index.html')
      data = data.toString().replace('</body>', '<script defer src="/bench.js"></script></body>');
    if (mode === 'simd' && name === 'detector.js') data = detector(data.toString());
    res
      .writeHead(200, {
        'Content-Type': types[extname(name)] || 'application/octet-stream',
        'Content-Security-Policy': csp,
      })
      .end(data);
  } catch {
    res.writeHead(500).end('stop');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = 'tcp:' + server.address().port;
origin = 'http://127.0.0.1:' + server.address().port;
let bound = false;
let browser;
const timeout = setTimeout(finish, 1100000);
try {
  if(desktop) {
    process.env.SITE=origin+'/?debug';
    browser=await startChrome(9378);
  } else {
  adb('reverse', '--no-rebind', port, port);
  bound = true;
  adb(
    'shell',
    'am',
    'start',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    origin + '/?debug',
    'com.android.chrome',
  );
  }
  await done;
  if (!passed) throw Error('Essai incomplet');
} finally {
  clearTimeout(timeout);
  browser?.close();
  server.close();
  if (bound) adb('reverse', '--remove', port);
}
