import fs from 'node:fs';
import {S, TRACK, recording, ref, detections, buildTracks, maskDensity, shapeMasks} from './replay.mjs';
import {coverage} from './yunet-coverage.mjs';
import assert from 'node:assert/strict';

const [work,side,group,...ids]=process.argv.slice(3);
assert.equal(ids[0],'-1');
const variants=ids.map(id=>({
  id,data:JSON.parse(fs.readFileSync(work+'/'+side+'-'+group+'-'+id+'.json')),
  frames:0,area:0,faces:0,miss:0,lost:0,rescued:0,tracks:0,away:0,boxes:0,
}));
for(const clip of Object.keys(variants[0].data)){
  const source=recording(clip+'.json');
  const entries=ref.filter(e=>e.clip===clip);
  assert(entries.length && entries.every(e=>e.checked));
  let base;
  for(const st of variants){
    const yu=st.data[clip];
    assert.equal(Object.keys(yu).length,Math.ceil(source.cf.whole.length/2));
    source.sizes[1920]=yu;
    const rows=detections(clip,null,source);
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);
    for(const n of maskDensity().counts)st.area+=n;
    st.frames+=rows.length;
    st.tracks+=S.tracks.length;
    const seen=entries.flatMap(coverage);
    base??=seen;
    st.faces+=seen.length;
    seen.forEach((ok,i)=>{
      if(!ok)st.miss++;
      if(!ok&&base[i])st.lost++;
      if(ok&&!base[i])st.rescued++;
    });
    for(const e of entries)for(const b of S.frames[e.frame]){
      const r=b.stable||b;
      st.boxes++;
      if(!e.faces.some(([x,y,w,h])=>x<r.x+r.w&&x+w>r.x&&y<r.y+r.h&&y+h>r.y))st.away++;
    }
  }
}
for(const st of variants){
  delete st.data;
  st.area=+(st.area*100/st.frames/2304).toFixed(5);
}
console.table(variants);
