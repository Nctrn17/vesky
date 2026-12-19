// node outils/dev-server.mjs puis node test/analyse.mjs
import assert from 'node:assert/strict';
import { startChrome } from './chrome-local.mjs';

for (const panne of [true, false]) {
  const { run, close } = await startChrome(panne ? 9368 : 9369);
  try {
    const result = await run(`
      const { S } = window.vesky, $ = id => document.getElementById(id);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      S.style = 'emoji';
      let stalled = false, resumed = false;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = async function () {
        if (stalled && !resumed) {
          resumed = true;
          await wait(250);
        }
        return play.call(this);
      };
      S.runners = [{detect: async bitmap => {
        bitmap.close();
        if (!${panne} && !stalled) {
          stalled = true;
          await wait(4600);
        } else await wait(45);
        return [];
      }}];
      let copies = 0;
      const capture = window.createImageBitmap.bind(window);
      if (${panne}) window.createImageBitmap = (...args) => ++copies === 4
        ? Promise.reject(new Error('panne simulée')) : capture(...args);
      const blob = await (await fetch('test/test2.mp4')).blob(), files = new DataTransfer();
      files.items.add(new File([blob], 'test2.mp4', {type:'video/mp4'}));
      $('file').files = files.files;
      $('file').dispatchEvent(new Event('change'));
      const deadline = performance.now() + 45000;
      while ($('s-review').hidden && $('homeError').hidden && $('fatal').hidden) {
        if (performance.now() > deadline) throw Error('analyse bloquée');
        await wait(100);
      }
      if ($('s-review').hidden) return { error: $('homeError').textContent, copies };
      const initial = S.style;
      $('styleBtn').click();
      return { initial, option:S.style, resumed, seeks:S.seekFallbacks,
        total:S.frames.length, covered:S.raw.filter(Boolean).length,
        slots:S.found.reduce((count, item) => count + item.j - item.i + 1, 0) };
    `);
    console.log(result);
    if (panne) {
      assert.ok(result.copies >= 4);
      assert.match(result.error, /analyse a échoué/);
    } else {
      const {seeks,...rest}=result;
      assert.ok(seeks < 75, 'Reprise image par image après une pause volontaire');
      assert.deepEqual(rest, {initial:'noir', option:'fondu', resumed:true, total:150, covered:150, slots:150});
    }
  } finally { await close(); }
}
