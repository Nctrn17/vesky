// node test/formes-reel.mjs dossier/reel [contrôle SCRFD.json]
import fs from 'node:fs';
import {S, TRACK, buildTracks, clips, detections, ref, shapeMasks} from './replay.mjs';
const scrfd = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3])) : {};
const pads = [TRACK.roundPadding];
const top = [];
const stats = pads.map(pad => ({pad, frames:0, masks:0, gain:0, max:0, improved:0,
  checked:0, provisional:0, center:0, yu:0, scrfd:0, ms:0, examples:[]}));

// Tout pixel touché par l'anticrénelage compte comme découvert. Pour chaque
// ligne, ôter des coins libérés les intervalles encore couverts par un masque.
function cut(rad, y) {
  return y >= rad ? 0 : Math.ceil(rad - Math.sqrt(y * (2 * rad - y)));
}
function freed(boxes, visit) {
  const rects = boxes.map(b => {
    const r = b.stable || b, x = Math.floor(r.x), y = Math.floor(r.y);
    return {x, y, right:x+Math.ceil(r.w)+1, end:y+Math.ceil(r.h)+1, c:b.corners};
  });
  const spans = new Map();
  for (const r of rects) {
    if (!r.c) continue;
    for (let k=0; k<4; k++) {
      const left = k===0 || k===3;
      for (let t=0; t<r.c[k]; t++) {
        const y = k<2 ? r.y+t : r.end-1-t;
        const n = cut(r.c[k],t);
        if (!n) continue;
        if (!spans.has(y)) spans.set(y, new Uint8Array(S.W));
        spans.get(y).fill(1, left ? r.x : r.right-n, left ? r.x+n : r.right);
      }
    }
  }
  let pixels=0;
  for (const [y,line] of spans) {
    for (const r of rects) {
      if (r.y>y || r.end<=y) continue;
      const a=y-r.y, b=r.end-1-y, c=r.c;
      const l = r.x + (c ? cut(c[0],a)+cut(c[3],b) : 0);
      const h = r.right - (c ? cut(c[1],a)+cut(c[2],b) : 0);
      line.fill(0, Math.max(l,0), Math.max(h,0));
    }
    for (let i=line.indexOf(1); i>=0;) {
      const end=line.indexOf(0,i);
      const right=end<0?S.W:end;
      pixels+=right-i;
      visit(y,i,right);
      i=line.indexOf(1,right);
    }
  }
  return pixels;
}

let total=0;
for(const clip of clips) {
  let center, yu;
  const rows=detections(clip,(cf,raw)=>{
    center=cf.whole.map((_,j)=>[...cf.s1920[j],...cf.s1280[j],...cf.all[j]].filter(d=>d[4]>=.55));
    yu=raw.map(row=>row.filter(d=>d[4]>=.55));
  });
  const entries = ref.filter(e=>e.clip+'.json'===clip);
  total+=rows.length;
  TRACK.roundPadding=0;
  buildTracks(rows);
  for(const st of stats) {
    const start=performance.now();
    shapeMasks(S.frames,rows,st.pad);
    st.ms+=performance.now()-start;
    let gain=0, peak=0, frame=0;
    for(const [j,boxes] of S.frames.entries()){
      if(!boxes.some(b=>b.corners)) continue;
      st.masks+=boxes.filter(b=>b.corners).length;
      const entry=entries.find(e=>e.frame===j);
      const seen=new Set();
      const sets={center:center[j],yu:yu[j],scrfd:scrfd[clip]?.[j]||[]};
      if(entry) sets[entry.checked?'checked':'provisional']=entry.faces;
      const pixels=freed(boxes,(y,l,r)=>{
        for(const key in sets) for(const d of sets[key]){
          if(d[0]>=r || d[0]+d[2]<=l || d[1]>=y+1 || d[1]+d[3]<=y || seen.has(d))continue;
          seen.add(d);
          st[key]++;
          if(st.examples.length<3)st.examples.push([clip.slice(0,5),j,key,l,y]);
        }
      });
      if(pixels)st.frames++;
      const points=pixels*100/S.W/S.H;
      if (points>peak) { peak=points; frame=j; }
      gain+=points;
      st.max=Math.max(st.max,points);
    }
    if(gain>0) {
      st.improved++;
      top.push({clip, gain:gain/rows.length, peak, frame});
    }
    st.gain+=gain;
  }
}
for(const st of stats)st.gain/=total;
console.log(JSON.stringify(stats));
console.log(top.sort((a,b)=>b.gain-a.gain).slice(0,5));
if(stats.some(s=>!s.frames||s.checked||s.provisional||s.center||s.yu||s.scrfd)) {
  throw Error('Aucun arrondi ou couverture en recul');
}
