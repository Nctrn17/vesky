// node outils/dev-server.mjs puis node test/camera-marges.mjs
import assert from 'node:assert/strict';
import { startChrome } from './chrome-local.mjs';

const { run, close } = await startChrome(9352);
try {
  const cases = await run(`
    const {S, retrack} = window.vesky;
    Object.assign(S, {W:1000, H:500, manual:[], kind:'video'});
    function scene(xs, offsets, opts={}) {
      S.raw = offsets.map((dx, i) => xs.map((x, id) => ({
        x:x+dx, y:100, w:50, h:60, s:opts.score ?? .9, sure:true, cf:true, at:i
      })));
      if (opts.repeat) S.raw[2] = S.raw[1];
      if (opts.miss) S.raw[1] = [];
      const measure = camera => {
        retrack({camera, stabilize:false});
        return S.frames[1].map(({x,y,w,h,track}) => [x,y,w,h,track.id]);
      };
      return {base:measure(false), adjusted:measure(true)};
    }
    const crowd = [100,350,600,850];
    return {
      pan:scene(crowd,[0,20,40]), reverse:scene(crowd,[40,20,0]),
      fixed:scene(crowd,[0,0,0]), sparse:scene([100,400],[0,20,40]),
      local:scene([100,160,220],[0,20,40]), missing:scene(crowd,[0,20,40],{miss:true}),
      repeated:scene(crowd,[0,20,40],{repeat:true}), weak:scene(crowd,[0,20,40],{score:.2}),
      stop:scene(crowd,[0,20,20])
    };
  `);
  for (const [name,{base,adjusted}] of Object.entries(cases)) {
    if (name !== 'pan' && name !== 'reverse') {
      assert.deepEqual(adjusted, base, name);
      continue;
    }
    assert.equal(adjusted.length, 4);
    adjusted.forEach(([x,y,w,h,id],i) => {
      const start = 100 + i*250;
      assert.equal(id, base[i][4]);
      assert.ok(w < base[i][2]);
      assert.ok(x <= start - 500/180 && x+w >= start + 90 + 500/180 - 1e-8);
      assert.ok(y <= 91 && y+h >= 169);
    });
  }
  console.log('OK', Object.keys(cases));
} finally { close(); }
