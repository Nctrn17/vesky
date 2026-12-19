// Serveur local par défaut. SITE=https://vesky.fr/?debug pour la version publiée.
// Seul le fichier de test synthétique est utilisé, après coupure réseau.
import {startChrome} from './chrome-local.mjs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {run,send,close}=await startChrome(9399);
try {
  const waitReady=async()=>{
    await new Promise(r=>setTimeout(r,1500));
    await run(`for(let i=0;i<300;i++){
      if(window.vesky&&!document.getElementById('file').disabled)return;
      await new Promise(r=>setTimeout(r,100));
    } throw Error('Chargement incomplet')`);
  };
  const submit=async()=>{
    const doc=await send('DOM.getDocument');
    const el=await send('DOM.querySelector',{nodeId:doc.result.root.nodeId,selector:'#file'});
    await send('DOM.setFileInputFiles',{nodeId:el.result.nodeId,files:[resolve('test/test2.mp4')]});
  };
  const status=()=>run(`return [navigator.onLine,document.getElementById('turboOption').hidden,
    document.getElementById('turbo').checked,document.getElementById('turbo').disabled]`);
  console.log(await run('return [location.origin,document.querySelector("#version").textContent,!!navigator.serviceWorker.controller]'));
  assert.deepEqual(await status(),[true,false,false,false]);
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await send('Page.reload');
  await waitReady();
  assert.deepEqual(await status(),[false,false,false,false]);
  await run("document.getElementById('turbo').click()");
  await submit();
  const review=`const wait=async id=>{for(let i=0;i<1800;i++){
    if(!document.getElementById(id).hidden)return;
    if(!document.getElementById('fatal').hidden||!document.getElementById('homeError').hidden)throw Error(document.body.innerText);
    await new Promise(r=>setTimeout(r,100))}throw Error('timeout')};
    const $=id=>document.getElementById(id);
    await wait('s-review');const {S}=vesky;
    const stats={online:navigator.onLine,initial:S.style,frames:S.frames.length,covered:S.raw.filter(Boolean).length,
      turbo:S.turboPasses,rechecks:S.turboRechecks,tracks:S.tracks.length,ms:S.scanMs,exports:[]};`;
  const result=await run(review+`
    for(const style of ['noir','fondu']){
      if(S.style!==style)$('styleBtn').click();
      $('export').click();await wait('s-done');await new Promise(r=>setTimeout(r,500));
      stats.exports.push([S.style,S.resultFile.size,$('result').duration,$('doneInfo').textContent]);
      if(style==='noir'){$('back').click();await wait('s-review')}
    }
    $('restart2').click();
    return stats;`);
  console.log(result);
  assert.equal(result.initial,'noir');
  assert.equal(result.frames,150);
  assert.equal(result.covered,150);
  assert.ok(result.turbo>0 && result.tracks>0);
  assert.deepEqual(result.exports.map(e=>e[0]),['noir','fondu']);
  for(const [,bytes,seconds,info] of result.exports){
    assert.ok(bytes>10000 && seconds===5);
    assert.match(info,/MP4, avec le son/);
  }
  assert.deepEqual(await status(),[false,false,false,false]);
  await submit();
  const normal=await run(review+'return stats;');
  console.log(normal);
  assert.equal(normal.covered,150);
  assert.equal(normal.turbo,0);
  assert.ok(normal.tracks>0);
  await run("await (await caches.open('vesky')).put('models/turbo-v1.bin',new Response('invalide'))");
  await send('Page.reload');await waitReady();
  assert.deepEqual(await status(),[false,true,false,true]);
  await send('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'});
  await send('Page.reload');await waitReady();
  assert.deepEqual(await status(),[false,true,false,true]);
  assert.equal(await run("return performance.getEntriesByType('resource').some(r=>r.name.includes('turbo-v1.bin'))"),false);
  console.log('OK, hors ligne, Turbo et standard, fichier invalide et mobile simulé');
}finally{close()}
