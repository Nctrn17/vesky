// Serveur local de Vesky lancé. Les six sources de recherche restent dans test/reel/.
// Usage : node test/camera.mjs [test/test2.mp4 ...] ; aucun fichier vidéo produit.
import { startChrome } from './chrome-local.mjs';

const clips = process.argv.length > 2 ? process.argv.slice(2) : [
  '01-2018-Women-s-March-NYC-00617.mp4',
  '05-A-Billion-People-ClimateStrike-rally-.mp4',
  '08-Boston-Straight-Pride-Parade-protest-.mp4',
  '05-Manifestacio-en-Erevano-la-23-an-de-n.mp4',
  '16-New-Year-s-Eve-in-Najaf-Al-Rawan-St.mp4',
  '34-Kolkata-on-streets-with-reclaim-the-n.mp4',
].map(c => 'test/reel/' + c);

async function bench(src, runner) {
  const { S, rejudge, maskDensity } = window.vesky;
  const v = document.createElement('video');
  const response = await fetch(src);
  if (!response.ok) throw new Error(src + ' : ' + response.status);
  const url = URL.createObjectURL(await response.blob());
  await new Promise((ok, fail) => {
    v.onerror = () => fail(new Error(src + ' ' + v.error?.message));
    v.onloadedmetadata = () => { v.currentTime = Math.min(4, v.duration / 2); };
    v.onseeked = ok;
    v.src = url;
  });
  const image = await createImageBitmap(v);
  URL.revokeObjectURL(url);
  const W = 640, H = 360, N = 60;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  Object.assign(S, { W, H, fps: 30, duration: N/30, kind: 'video', manual: [] });
  const cache = new Map(), rows = [];
  const edge = r => {
    const l = Math.floor(r.x), t = Math.floor(r.y);
    return [l, t, l + Math.ceil(r.w) + 1, t + Math.ceil(r.h) + 1];
  };
  for (const [mode, move] of Object.entries({
    fixe: () => [0,0,1],
    lent: i => [40*Math.sin(Math.PI*i/30),0,1],
    rapide: i => [40*Math.sin(Math.PI*i/6),0,1],
    secousses: i => [10*Math.sin(i*2.7),7*Math.sin(i*1.7),1],
    zoom: i => [0,0,1+.12*Math.sin(Math.PI*i/30)],
  })) {
    S.found = [];
    for (let i=0; i<N; i++) {
      const [x,y,z] = move(i);
      const k = 1.3*z*Math.max(W/image.width,H/image.height);
      const w = Math.round(k*image.width), h = Math.round(k*image.height);
      const left = Math.round((W-w)/2+x), top = Math.round((H-h)/2+y);
      const small = i%2 === 0;
      const key = [left,top,w,h,small].join('/');
      if (!cache.has(key)) {
        ctx.drawImage(image, left, top, w, h);
        cache.set(key, await runner.detect(await createImageBitmap(canvas), 1920, small));
      }
      S.found.push({ found: cache.get(key), i, j:i, small });
    }
    rejudge({}, {stabilize:true});
    const area = [0,0], jitter = [0,0], changes = [0,0];
    const fields = [new Uint8Array(W*H), new Uint8Array(W*H)];
    let masks = 0, corrected = 0;
    const history = new Map();
    for (let j=0; j<N; j++) {
      for (const f of fields) f.fill(0);
      for (const r of S.frames[j]) {
        masks++;
        if (r.stable) corrected++;
        const pair = [edge(r),edge(r.stable || r)];
        if (pair[1].some((v,i)=> i<2 ? v>pair[0][i] : v<pair[0][i])) throw Error('Perte de couverture');
        const prev = history.get(r.track);
        for (let k=0;k<2;k++) {
          const [l,t,x,b] = pair[k];
          if (x>0 && l<W) for (let y=Math.max(0,t);y<Math.min(H,b);y++)
            fields[k].fill(1,y*W+Math.max(0,l),y*W+Math.min(x,W));
          if (!prev || prev.j!==j-1 || !prev.last) continue;
          for (let e=0;e<4;e++) {
            const d1 = prev.pair[k][e]-prev.last[k][e], d2 = pair[k][e]-prev.pair[k][e];
            jitter[k] += Math.max(0,Math.abs(d1)+Math.abs(d2)-Math.abs(d1+d2));
            changes[k] += Math.abs(d2-d1);
          }
        }
        history.set(r.track,{j,pair,last: prev?.j===j-1 ? prev.pair : null});
      }
      for (let k=0;k<2;k++) for (const value of fields[k]) area[k]+=value;
    }
    const start = performance.now();
    for (let k=0;k<10;k++) maskDensity();
    rows.push({mode, masks, corrected, area:area.map(a=>100*a/(W*H*N)), jitter, changes,
               densityMs:(performance.now()-start)/10});
  }
  image.close();
  return rows;
}

const browser = await startChrome(9348);
try {
  await browser.run('window.cameraRunner = await window.vesky.localRunner();');
  const results = [];
  for (const path of clips) {
    results.push(...await browser.run('return ('+bench.toString()+')('+JSON.stringify(path)+',window.cameraRunner);'));
    console.log(path, 'OK');
  }
  for (const mode of new Set(results.map(r=>r.mode))) {
    const rows = results.filter(r=>r.mode===mode);
    const sum = fn => rows.reduce((a,r)=>a+fn(r),0);
    const mean = fn => +(sum(fn)/rows.length).toFixed(4);
    console.log(mode, { before:mean(r=>r.area[0]), after:mean(r=>r.area[1]),
      masks:sum(r=>r.masks), corrected:sum(r=>r.corrected),
      jitter:[0,1].map(k=>sum(r=>r.jitter[k])), changes:[0,1].map(k=>sum(r=>r.changes[k])),
      densityMs:mean(r=>r.densityMs) });
  }
} finally { browser.close(); }
