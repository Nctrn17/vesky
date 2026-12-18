// node test/yunet-revue.mjs chemin/vers/reel
import assert from 'node:assert/strict';
import { S, TRACK, buildTracks, clips, recording, detections, ref, maskDensity, shapeMasks, reviewCandidate } from './replay.mjs';

import {reference} from './revue-reference.mjs';
// Pas d'auto-confirmation et pas de double vote à basse cadence.
S.W=640; S.H=360;
const cf = {x:10,y:15,w:40,h:56,s:.5,cf:true};
const track = {dets:new Map([[0,cf],[1,cf]])};
const evidence = {guards:[{...cf,cf:false}]};
const impact = rows => reviewCandidate(track,rows).impact;
assert.equal(impact([evidence,evidence]),impact([evidence]));
assert.ok(impact([evidence]) < impact([]));
cf.cf = false;
assert.equal(impact([evidence,evidence]),impact([]));

for(const size of [1920,1280]){
const stats = ['ancien','nouveau'].map(mode=>({size,mode, first:0, absent:0, total:0, clips:0, gain:0, ms:0}));
for (const clip of clips) {
  let evidence;
  const data=recording(clip);
  const rows = detections(clip,(cf)=>{
    // YuNet des images impaires est réservé au contrôle.
    evidence = cf.whole.map((_,j)=>[
      ...cf.s1920[j],...cf.s1280[j],...cf.all[j],...(j%2 ? data.sizes[1920][j] : [])
    ].filter(d=>d[4]>=.55));
  },data,size);
  buildTracks(rows);
  shapeMasks(S.frames,rows,TRACK.roundPadding);
  for (const e of ref) if (e.clip+'.json'===clip) evidence[e.frame].push(...e.faces);
  const base = maskDensity().counts;
  for (const st of stats) {
    const start = performance.now();
    const ranked = S.tracks.map(t=>({t,score:st.mode==='ancien'?reference(t,rows):reviewCandidate(t,rows).impact}));
    st.ms += performance.now()-start;
    const top = ranked.sort((a,b)=>b.score-a.score).slice(0,5).map(r=>r.t);
    const candidates = new Set(top);
    for (const [j,boxes] of S.frames.entries()) {
      for (const b of boxes) {
        if (!candidates.has(b.track)) continue;
        const r = b.stable || b;
        if (evidence[j].some(([x,y,w,h])=>r.x<x+w && r.x+r.w>x && r.y<y+h && r.y+r.h>y))
          candidates.delete(b.track);
      }
    }
    st.first += Number(candidates.has(top[0]));
    st.absent += candidates.size;
    st.total += top.length;
    // Simulation hors application. L'absence de recoupement ne prouve pas une erreur.
    for (const t of candidates) t.off=[{from:0,off:true}];
    const after = maskDensity().counts;
    for (const t of candidates) t.off=[];
    let gain = 0;
    for (let j=0;j<base.length;j++) gain+=base[j]-after[j];
    st.gain += gain*100/2304/base.length/clips.length;
    if (gain>0) st.clips++;
  }
}
console.table(stats);
assert.ok(stats[1].first >= stats[0].first && stats[1].absent >= stats[0].absent);
assert.ok(stats[1].absent > stats[0].absent);
}
