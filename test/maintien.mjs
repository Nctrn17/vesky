// Lancer node outils/dev-server.mjs puis node test/maintien.mjs
import assert from 'node:assert/strict';
import { startChrome } from './chrome-local.mjs';

const { run, close } = await startChrome(9353);
try {
  const cases = await run(`
    const {S, retrack} = window.vesky;
    Object.assign(S, {W:640,H:360,manual:[],kind:'video'});
    function scene(indices, score, cf=true, hold=4, adaptiveHold=true) {
      S.raw = Array.from({length:24}, () => []);
      const d = { x:100,y:100,w:12,h:15,cf,sure:true,s:score,at:indices[0] };
      for (const i of indices) S.raw[i] = [d];
      retrack({hold, adaptiveHold});
      const visible = S.frames.flatMap((f,i)=>f.length?[i]:[]);
      return [S.tracks[0].leading, visible[0], visible.at(-1), visible.length];
    }
    function guard(frame, x) {
      S.found = Array.from({length:24}, (_,i) => ({
        i, j:i, small:i%2===0,
        found:i===8 ? [{x:100,y:100,w:40,h:50,cf:true,s:.25}]
          : i===frame ? [{x,y:100,w:90,h:100,s:.8}] : []
      }));
      window.vesky.rejudge({}, {hold:4, adaptiveHold:true});
      const t = S.tracks[0];
      return [t.leading,t.trailing,S.tracks.length,S.frames[3].length,S.frames[13].length];
    }
    return {
      isolated:scene([8],.29), repeated:scene([8,9],.39), medium:scene([8],.4),
      strong:scene([8],.5), small:scene([8],.32,false), gap:scene([8,13],.25),
      short:scene([8,12],.25), start:scene([0],.25), end:scene([23],.25),
      disabled:scene([8],.25,true,4,false), capped:scene([8],.45,true,1),
      zero:scene([8],.25,true,0),
      before:guard(4,110), after:guard(12,110), distant:guard(4,500)
    };
  `);
  assert.deepEqual(cases, {
    isolated:[1,6,10,5], repeated:[1,6,11,6], medium:[3,4,12,9],
    strong:[4,3,13,11], small:[4,3,13,11], gap:[4,3,18,16],
    short:[2,5,15,11], start:[1,0,2,3], end:[1,21,23,3],
    disabled:[4,3,13,11], capped:[1,6,10,5], zero:[0,7,9,3],
    before:[4,1,1,1,0], after:[1,4,1,0,1], distant:[1,1,1,0,0]
  });
  console.log('OK, maintien adaptatif', Object.keys(cases).length, 'cas');
} finally { close(); }
