// node test/decor.mjs dossier-reel
import {S,TRACK,recording,clips,detections,ref,buildTracks,shapeMasks,zoneVisits,reviewCandidate} from './replay.mjs';
import assert from 'node:assert/strict';

const stats={}, timing={}, ranking={};
for(const clip of clips){
  const source=recording(clip);
  const annotations=ref.filter(e=>e.clip+'.json'===clip);
  const evidence=source.cf.whole.map((_,j)=>[
    ...source.cf.s1920[j],...source.cf.s1280[j],...source.cf.all[j],
    ...(j%2?source.sizes[1920][j]:[])
  ].filter(d=>d[4]>=.55));
  for(const size of [1920,1280]){
    const rows=detections(clip,null,source,size);
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);

    const details=new Map();
    for(const t of S.tracks){
      const f=[];
      const item=reviewCandidate(t,rows,f);
      details.set(t,{item,weak:f[1]<.5&&!f[6],hit:false,away:true});
    }
    for(const [j,boxes] of S.frames.entries()){
      const faces=annotations.find(e=>e.frame===j)?.faces||[];
      for(const b of boxes){
        const r=b.stable||b,t=details.get(b.track);
        const overlaps=([x,y,w,h])=>r.x<x+w&&r.x+r.w>x&&r.y<y+h&&r.y+r.h>y;
        if(faces.some(overlaps))t.hit=true;
        if(t.hit||evidence[j].some(overlaps))t.away=false;
      }
    }
    const tm=timing[size]??={frames:0,tracks:0,available:0,camera:0,ms:0,clips:0};
    tm.frames+=rows.length;
    tm.tracks+=details.size;
    let any=false;
    for(const [track,a] of details){
      const start=performance.now();
      const visits=zoneVisits(track);
      tm.ms+=performance.now()-start;
      a.returns=visits.length>0;
      a.confirmed=visits.some(v=>!details.get(v.track).weak);
      if(visits.length)tm.available++;
      if(visits.some(v=>v.camera)){tm.camera++;any=true;}
      const seen=new Set();
      for(const e of visits){
        assert(e.track.dets.has(e.frame));
        assert(S.frames[e.frame].some(r=>r.track===e.track));
        // Une seule occurrence par piste et par type, ou par paire orientée vers le futur.
        if(e.track!==track&&e.frame<track.lastIdx)continue;
        const b=details.get(e.track);
        const key=[size,e.camera?'camera':'fixe',track===e.track?'trou':'retour',a.weak&&b.weak?'faible':'autre'].join('-');
        if(seen.has(key))continue;
        seen.add(key);
        const s=stats[key]??={n:0,away:0,hit:0,checked:0,clips:new Set()};
        s.n++;s.clips.add(clip);
        if(a.away&&b.away)s.away++;
        if(a.hit||b.hit){s.hit++;if(annotations[0].checked)s.checked++;}
      }
    }
    if(any)tm.clips++;
    // Simulation du classement, sans modifier la protection ni les suggestions en production.
    const pool=[...details.values()].sort((a,b)=>b.item.impact-a.item.impact).slice(0,10);
    for(const weight of [1,.25,2,4]){
      const score=a=>a.item.impact*(a.returns?(a.confirmed?Math.min(weight,1):Math.max(weight,1)):1);
      const top=[...pool].sort((a,b)=>score(b)-score(a)).slice(0,5);
      const stat=ranking[size+'-'+weight]??={away:0,hit:0};
      stat.away+=top.filter(a=>a.away).length;
      stat.hit+=top.filter(a=>a.hit).length;
    }
  }
}
for(const s of Object.values(stats))s.clips=s.clips.size;
console.table(stats);
console.table(timing);
console.table(ranking);
