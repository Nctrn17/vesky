// Serveur local lancé, chemins relatifs à la racine du dépôt.
import { startChrome } from './chrome-local.mjs';
import assert from 'node:assert/strict';

const { run, send, close } = await startChrome(9351);
try {
  for (const clip of process.argv.slice(2)) {
    const result = await run(`
      const path = ${JSON.stringify(clip)};
      const response = await fetch(path);
      if (!response.ok) throw Error(path);
      const dt = new DataTransfer();
      dt.items.add(new File([await response.blob()], 'scene.mp4', {type:'video/mp4'}));
      const input = document.getElementById('file');
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
      const deadline = performance.now() + 180000;
      while (document.getElementById('s-review').hidden) {
        if (performance.now() > deadline || !document.getElementById('fatal').hidden)
          throw Error(document.getElementById('fatal').textContent || path);
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      const { S, retrack, maskDensity } = window.vesky;
      const tracks = S.tracks.length;
      const snapshot = () => maskDensity().counts;
      const original = snapshot();
      const option = ${JSON.stringify(process.env.SHAPE ? 'roundPadding' : process.env.HOLD ? 'adaptiveHold' : 'camera')};
      const shape = option === 'roundPadding';
      const rounded = S.frames.filter(bs=>bs.some(b=>b.corners)).length;
      const canvas = document.createElement('canvas');
      canvas.width = S.W;
      canvas.height = S.H;
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      const measure = () => {
        if (!shape) return;
        const times = [];
        for(let k=0;k<5;k++) {
          const start = performance.now();
          for(let j=0;j<S.frames.length;j++) window.vesky.paint(ctx,j/S.fps,false);
          ctx.getImageData(0,0,1,1);
          times.push(performance.now()-start);
        }
        return times.sort((a,b)=>a-b)[2];
      };
      const shortened = S.tracks.filter(t => t.leading < 4 || t.trailing < 4).length;
      retrack({[option]:false});
      const before = snapshot();
      const beforeMs = measure();
      const oldTracks = S.tracks.length;
      retrack({[option]:shape ? .06 : true});
      const afterMs = measure();
      const after = snapshot();
      const area = a => a.reduce((x,y) => x+y,0)*100/a.length/2304;
      return { option, shortened, rounded, beforeMs, afterMs, frames:before.length, tracks, oldTracks, before:area(before), after:area(after),
        changed:after.filter((v,i)=>v!==before[i]).length, repeat:after.every((v,i)=>v===original[i]) };
    `);
    console.log(clip, result);
    assert.ok(result.repeat && result.frames > 0 && result.tracks === result.oldTracks);
    await send('Page.reload');
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
} finally { close(); }
