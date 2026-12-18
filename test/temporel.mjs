import {reference} from './revue-reference.mjs';
// node test/temporel.mjs dossier-reel sortie.json
import fs from 'node:fs';
import {S,TRACK,recording,clips,detections,ref,buildTracks,shapeMasks,reviewCandidate} from './replay.mjs';
import assert from 'node:assert/strict';

const split=JSON.parse(fs.readFileSync(new URL('../entrainement/reel-ab.json',import.meta.url)));
const output=[];
for(const clip of clips){
  const source=recording(clip);
  const annotations=ref.filter(e=>e.clip+'.json'===clip);
  const group=split.A.includes(annotations[0].clip)?'A':split.B.includes(annotations[0].clip)?'B':'jour';
  assert(annotations.every(e=>!!e.checked===(group!=='jour')));
  // Référence identique aux deux cadences, jamais utilisée comme entrée du classement.
  const evidence=source.cf.whole.map((_,j)=>[
    ...source.cf.s1920[j],...source.cf.s1280[j],...source.cf.all[j],
    ...(j%2?source.sizes[1920][j]:[])
  ].filter(d=>d[4]>=.55));
  for(const size of [1920,1280]){
    const rows=detections(clip,null,source,size);
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);
    const start=performance.now();
    const tracks=new Map();
    for(const t of S.tracks){
      const features=[];
      const {impact}=reviewCandidate(t,rows,features);
      assert(features.every(Number.isFinite));
      tracks.set(t,{features,impact:reference(t,rows),current:impact,away:true,hit:false,area:0});
    }
    const ms=performance.now()-start;
    for(const [j,boxes] of S.frames.entries()){
      const faces=annotations.find(e=>e.frame===j)?.faces||[];
      for(const b of boxes){
        const r=b.stable||b, t=tracks.get(b.track);
        const overlaps=([x,y,w,h])=>r.x<x+w&&r.x+r.w>x&&r.y<y+h&&r.y+r.h>y;
        if(faces.some(overlaps))t.hit=true;
        if(t.hit||evidence[j].some(overlaps))t.away=false;
        t.area+=r.w*r.h/(S.W*S.H*S.frames.length);
      }
    }
    output.push({clip,group,size,ms,tracks:[...tracks.values()]});
  }
}
fs.writeFileSync(process.argv[3],JSON.stringify(output));
console.log(output.length,'rejeux');
