// Simuler les suppressions sans toucher aux exports. Exécuter avec le dossier reel.
import { S, TRACK, buildTracks, clips, detections, ref, maskDensity, shapeMasks, raster, compare } from './replay.mjs';

function isolated(track, rows) {
  const first = track.dets.keys().next().value;
  if (track.lastIdx-first >= 5) return false;
  const seen = new Set(track.dets.values());
  for (let j=Math.max(0,first-6); j<=Math.min(rows.length-1,track.lastIdx+6); j++) {
    for (const p of rows[j].concat(rows[j].guards || [])) {
      if (seen.has(p)) continue;
      for (const d of seen) {
        const m = .25 * Math.max(d.w,d.h) + 6;
        if (p.x < d.x+d.w+m && p.x+p.w > d.x-m && p.y < d.y+d.h+m && p.y+p.h > d.y-m)
          return false;
      }
    }
  }
  return true;
}

const stats = [];
for (const cf of [true,false]) for (const filter of ['faible','isolé']) {
  stats.push({cf, filter, tracks:0, masks:0, gain:0, checked:0, provisional:0,
              lostChecked:0, lostProvisional:0, pixels:0, extra:0});
}
let frames=0;
for (const clip of clips) {
  let evidence;
  const rows = detections(clip,(cf,yu)=>{
    evidence = cf.whole.map((_,j)=>[
      ...cf.s1920[j],...cf.s1280[j],...cf.all[j],...yu[j]
    ].filter(d=>d[4]>=.55));
  });
  buildTracks(rows);
  shapeMasks(S.frames,rows,TRACK.roundPadding);
  const entries = ref.filter(e=>e.clip+'.json'===clip);
  const base = S.frames, density = maskDensity().counts;
  const images = entries.map(e=>raster(base[e.frame]));
  frames += base.length;
  for (const st of stats) {
    const cut = st.cf ? .35 : .4;
    const drop = new Set(S.tracks.filter(t=>
      [...t.dets.values()].every(d=>Boolean(d.cf)===st.cf && d.s<cut) &&
      (st.filter==='faible' || isolated(t,rows))
    ));
    st.tracks += drop.size;
    S.frames = base.map(row=>row.filter(b=>!drop.has(b.track)));
    const counts = maskDensity().counts;
    for (let j=0;j<base.length;j++) {
      if (base[j].length===S.frames[j].length) continue;
      st.masks += base[j].length-S.frames[j].length;
      st.gain += density[j]-counts[j];
      if (st.filter==='isolé' && evidence[j].length) {
        const z = {checked:0,lostChecked:0,pixels:0};
        compare(raster(base[j]),raster(S.frames[j]),{faces:evidence[j],checked:true},z);
        st.extra += z.lostChecked;
      }
    }
    entries.forEach((e,i)=>compare(images[i],raster(S.frames[e.frame]),e,st));
  }
}
for (const st of stats) {
  st.gain = +(100*st.gain/frames/2304).toFixed(4);
  if (st.filter==='faible') st.extra=null;
}
console.table(stats);
