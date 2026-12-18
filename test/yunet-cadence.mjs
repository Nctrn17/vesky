// node test/yunet-cadence.mjs chemin/vers/reel
import {S, TRACK, recording, clips, ref, detections, buildTracks, maskDensity, shapeMasks} from './replay.mjs';

const fast = process.argv.includes('--fast');
const variants = fast ? [[1280,2],[1440,3],[1920,4],[1920,5],[1920,6]] :
  [[1920,2],[1280,2],[1920,3],[1920,4],[1440,2],[1920,1]];
const stats = variants.map(([size,every])=>
  ({size,every,area:0,frames:0,tracks:0,checked:0,provisional:0,lost:0,rescued:0,clipsWorse:0}));

import {coverage} from './yunet-coverage.mjs';
for(const clip of clips){
  const source=recording(clip);
  if (fast && Math.max(source.cf.W,source.cf.H)<=1440) continue;
  const entries=ref.filter(e=>e.clip+'.json'===clip);
  let base;
  for(const st of stats){
    const rows=detections(clip,null,source,st.size,st.every);
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);
    for(const n of maskDensity().counts) st.area+=n;
    st.frames+=rows.length;
    st.tracks+=S.tracks.length;
    const seen=entries.flatMap(coverage);
    base??=seen;
    if (seen.filter(Boolean).length < base.filter(Boolean).length) st.clipsWorse++;
    seen.forEach((ok,i)=>{
      if(!ok)st[entries[0].checked?'checked':'provisional']++;
      if(ok&&!base[i])st.rescued++;
      if(!ok&&base[i])st.lost++;
    });
  }
}
for(const st of stats) st.area=+(st.area*100/st.frames/2304).toFixed(4);
console.table(stats);
