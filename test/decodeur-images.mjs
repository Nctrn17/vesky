// node outils/dev-server.mjs puis node test/decodeur-images.mjs
// La fermeture d'un décodeur vidéo doit attendre que ses images, leurs copies et les images construites à partir
// d'elles soient toutes rendues : sur Android, les images encore en file se figeaient sur la même image.
import assert from 'node:assert/strict';
import { startChrome } from './chrome-local.mjs';

const { run, close } = await startChrome(9371);
try {
  const r = await run(`
    const MB = await import('./vendor/mediabunny/mediabunny.min.mjs');
    const blob = await (await fetch('test/test2.mp4')).blob();
    const input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const kept = []; let total = 0;
    const decoder = new VideoDecoder({ output: (f) => { total++; if (kept.length < 3) kept.push(f); else f.close(); }, error: () => {} });
    decoder.configure(await track.getDecoderConfig());
    for await (const p of new MB.EncodedPacketSink(track).packets()) decoder.decode(p.toEncodedVideoChunk());
    await decoder.flush();
    const states = [];
    const copy = kept[0].clone(), built = new VideoFrame(kept[1], { timestamp: 0 });
    decoder.close(); states.push(decoder.state);          // 3 images, 1 copie, 1 image construite : encore ouvert
    kept.forEach((f) => f.close()); states.push(decoder.state);   // la copie et l'image construite retiennent encore
    copy.close(); states.push(decoder.state);
    built.close(); states.push(decoder.state);            // plus rien : fermé
    // Sans image en attente, la fermeture est immédiate.
    const idle = new VideoDecoder({ output: (f) => f.close(), error: () => {} });
    idle.configure(await track.getDecoderConfig());
    idle.close(); states.push(idle.state);
    input.dispose();
    return { garde: !!window.veskyDecoderGuard, total, states, instance: built instanceof VideoFrame && kept[0] instanceof VideoFrame };
  `);
  assert.equal(r.garde, true);
  assert.equal(r.total, 150);
  assert.equal(r.instance, true);
  assert.deepEqual(r.states, ['configured', 'configured', 'configured', 'closed', 'closed']);
  console.log('OK, le décodeur reste ouvert tant qu\'une de ses images attend');
} finally {
  close();
}
