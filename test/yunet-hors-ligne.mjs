// Démarre son propre serveur, puis l'arrête avant le rechargement et l'inférence.
import { startChrome } from './chrome-local.mjs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';

const server=spawn(process.execPath,['outils/dev-server.mjs'],{
  env:{...process.env,PORT:'5197'},windowsHide:true,stdio:['ignore','pipe','inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Serveur indisponible')})]);
  process.env.SITE='http://localhost:5197/';
  browser=await startChrome(9364);
  const {run,send}=browser;
  const bytes=await run(`
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    const r=await caches.match(new URL('models/yunet.onnx',location.href));
    return (await r.arrayBuffer()).byteLength;
  `);
  assert.equal(bytes,322727);
  // Remplacer uniquement le modèle du profil temporaire, serveur bientôt coupé.
  if(process.argv[2]){
    const encoded=readFileSync(process.argv[2]).toString('base64');
    const installed=await run(`
      const cache=await caches.open('vesky');
      const url=new URL('models/yunet.onnx',location.href);
      const raw=Uint8Array.from(atob('${encoded}'),c=>c.charCodeAt(0));
      await cache.put(url,new Response(raw));
      return (await (await caches.match(url)).arrayBuffer()).byteLength;
    `);
    assert.equal(installed,bytes);
  }
  const stopped=once(server,'exit');
  server.kill();
  await stopped;
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await send('Page.reload');
  await new Promise(resolve=>setTimeout(resolve,1500));
  const ok=await run(`
    const runner=await window.vesky.localRunner();
    const canvas=document.createElement('canvas');
    canvas.width=320;canvas.height=320;
    const result=await runner.detect(await createImageBitmap(canvas),1920,true);
    return !navigator.onLine && !!navigator.serviceWorker.controller && Array.isArray(result);
  `);
  assert.ok(ok);
  const review = await run(`
    const {S,rejudge,setupBriefReview}=window.vesky;
    S.kind='video'; S.W=640; S.H=360;
    S.found=Array.from({length:12},(_,i)=>({
      i,j:i,small:true,found:Array.from({length:8},(_,k)=>({
        x:10+k*75+i,y:100,w:36,h:48,s:.5+.01*k,cf:true
      }))
    }));
    rejudge({});
    const state=()=>JSON.stringify([S.frames,S.tracks.map(t=>t.off)]);
    const before=state();
    setupBriefReview();
    return [document.getElementById('brief').textContent,before===state()];
  `);
  assert.deepEqual(review,['À vérifier (5) →',true]);
  const protectedPixels=await run(`
    const {S,paint}=window.vesky;
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    let total=0;
    for (const [w,h] of [[640,360],[360,640],[641,359]]) {
      canvas.width=S.W=w; canvas.height=S.H=h;
      const box=(x,y,width,height)=>({x,y,w:width,h:height,track:{off:[]}});
      S.frames=[[box(-30,20,110,130),box(45,50,100,110),
        {...box(172.5,35,130,130),corners:[23,18,3,14]},
        box(w-58,h-65,80,100)]];
      S.manual=[{cx:.48,cy:.73,size:.18,t0:0,t1:1}];
      S.fps=30;
      const draw=(style,image)=>{
        const fresh=document.createElement('canvas'); fresh.width=w;fresh.height=h;
        const ctx=fresh.getContext('2d',{willReadFrequently:true});
        S.style=style;
        if(image)ctx.putImageData(image,0,0);
        else {ctx.fillStyle='white';ctx.fillRect(0,0,w,h);}
        paint(ctx,0,false);
        return ctx.getImageData(0,0,w,h);
      };
      const changed=ctx.createImageData(w,h);
      changed.data.fill(255);
      const mask=draw('noir',changed);
      const ref=draw('fondu',changed);
      for(let i=0;i<mask.data.length;i+=4){
        if(mask.data[i]===0){
          changed.data[i]=13;changed.data[i+1]=i%255;changed.data[i+2]=72;
          total++;
        }
      }
      const control=draw('noir',changed);
      const baseDiff=mask.data.findIndex((x,i)=>x!==control.data[i]);
      if(baseDiff>=0)throw Error('Écart noir '+[baseDiff,mask.data[baseDiff],control.data[baseDiff],changed.data[baseDiff]]);
      const after=draw('fondu',changed);
      const diff=ref.data.findIndex((x,i)=>x!==after.data[i]);
      if(diff>=0)throw Error('Écart '+[w,h,Math.floor(diff/4)%w,Math.floor(diff/4/w),mask.data[diff],ref.data[diff],after.data[diff]]);
    }
    return total;
  `);
  assert.ok(protectedPixels>100000);
  console.log('Fondu hors ligne, pixels modifiés sans effet',protectedPixels);
  console.log('OK, YuNet et CenterFace chargés et exécutés hors ligne');
} finally {
  browser?.close();
  if(!server.killed)server.kill();
}
