import fs from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = process.argv[2];
if (!root) throw Error('Indiquer le répertoire reel');
const read = (...parts) => JSON.parse(fs.readFileSync(join(root, ...parts), 'utf8'));
const archive = (dir, clip) => read('labo-2026-11-21', dir, clip);
const ref = read('reel.json');


// Même suivi que dans le navigateur, sans DOM ni modèle. Seul le code du dépôt est exécuté.
const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function part(from, to) {
  const start = src.indexOf(from), stop = src.indexOf(to, start);
  assert.ok(start >= 0 && stop > start, 'Section introuvable ' + from);
  return src.slice(start, stop);
}
const { S, TRACK, buildTracks, judge, linkPasses, iou, maskDensity, shapeMasks, zoneVisits, reviewCandidate } = Function([
  'let timelineDirty, briefList; const S = {manual: []};',
  part('const JUDGE =', 'const DET_SIDE_DEEP'),
  part('const clamp =', '/* ----------'),
  part('function grow(', '/* ---------- Dessin'),
  part('function manualRect', 'const isRemoved'),
  part('function inMask', 'function densityLabel'),
  part('function reviewCandidate(', 'let briefList'),
  'return { S, TRACK, buildTracks, judge, linkPasses, iou, maskDensity, shapeMasks, zoneVisits, reviewCandidate };',
].join('\n'))();

function recording(clip) {
  return {cf:archive('cfn',clip), sizes:archive('yu',clip), dark:archive('sombre',clip)};
}

function detections(clip, inspect, {cf, sizes, dark} = recording(clip), size = 1920, every = 2) {
  // Les archives évitent les doublons quand le côté maximal dépasse
  // déjà la taille source. YuNet n'agrandit jamais une petite vidéo.
  const yu = sizes[Math.max(cf.W, cf.H) <= size ? 1920 : size];
  if (inspect) inspect(cf, yu);
  S.W = cf.W;
  S.H = cf.H;
  const center = list => list.filter(r => r[4] >= .1).map(([x,y,w,h,s]) => ({x,y,w,h,s,cf:true}));
  const rows = cf.whole.map((list, i) => {
    const dk = dark.mean[i] < 40, small = i % every === 0;
    let boxes = center(list);
    if (dk && dark.e640[i]) {
      boxes.push(...center(dark.e640[i]));
      const keep = [];
      for (const b of boxes.sort((a,b) => b.s - a.s)) {
        if (!keep.some(q => iou(b,q) >= .3)) keep.push(b);
      }
      boxes = keep;
    }
    if (small) boxes.push(...yu[i].filter(r => r[4] >= .15).map(([x,y,w,h,s]) => ({x,y,w,h,s,dk})));
    const row = judge(boxes);
    for (const b of row) b.at = i;
    row.small = small;
    return row;
  });
  linkPasses(rows);
  return rows;
}

function raster(rects) {
  const img = new Uint8Array(S.W*S.H);
  for(const rect of rects) {
    const r=rect.stable || rect, x=Math.floor(r.x), y=Math.floor(r.y);
    const l=Math.max(0,x), right=Math.min(S.W,x+Math.ceil(r.w)+1);
    if(right<=l) continue;
    const end=Math.min(S.H,y+Math.ceil(r.h)+1);
    for(let i=Math.max(0,y); i<end; i++) img.fill(1,i*S.W+l,i*S.W+right);
  }
  return img;
}
function compare(a,b,entry,stat) {
  for(const [x,y,w,h] of entry.faces) {
    let loss=0;
    for(let j=Math.max(0,Math.floor(y)); j<Math.min(S.H,y+h); j++)
      for(let i=Math.max(0,Math.floor(x)); i<Math.min(S.W,x+w); i++)
        if(a[j*S.W+i] && !b[j*S.W+i]) loss++;
    stat[entry.checked?'checked':'provisional']++;
    if(loss) stat[entry.checked?'lostChecked':'lostProvisional']++;
    stat.pixels+=loss;
  }
}

const clips = fs.readdirSync(join(root, 'labo-2026-11-21', 'cfn')).filter(c => c.endsWith('.json'));
assert.ok(clips.length);
export { S, TRACK, buildTracks, maskDensity, clips, ref, detections, raster, compare, shapeMasks, zoneVisits, reviewCandidate, recording };
