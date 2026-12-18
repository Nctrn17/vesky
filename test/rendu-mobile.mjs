// Génère un banc de dessin autonome sans image source ni accès au réseau.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {S,TRACK,clips,recording,detections,buildTracks,shapeMasks} from './replay.mjs';
import assert from 'node:assert/strict';
const src=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const code=src.slice(src.indexOf('function manualRect('),src.indexOf('/* ---------- Vérification ----------'));
assert(code.includes('function sceneTone(')&&code.includes('function paint('));
const frames=[];
for(const clip of clips.filter(c=>/^(01-2018|16-New-Year|26-School)/.test(c))){
  const rows=detections(clip,null,recording(clip));
  buildTracks(rows);
  shapeMasks(S.frames,rows,TRACK.roundPadding);
  assert.equal(S.W,1920);
  assert.equal(S.H,1080);
  for(const list of S.frames.slice(90,110)){
    frames.push(list.map(b=>{
      const {x,y,w,h}=b.stable||b;
      return [x,y,w,h,b.corners].map(n=>typeof n==='number'?Math.round(n*10)/10:n);
    }));
  }
}
assert.equal(frames.length,60);
mkdirSync('test/rendu',{recursive:true});
writeFileSync('test/rendu/mobile.html',`<!doctype html><html lang="fr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';style-src 'unsafe-inline'">
<title>Vesky · Test hors ligne</title>
<style>body{background:#161619;color:#fff;font:17px/1.5 system-ui;max-width:680px;margin:auto;padding:20px}
h1{color:#e4ff3a;line-height:1.1}canvas{width:100%}button{background:#e4ff3a;color:#151518;padding:14px;border:none;font:inherit;font-weight:bold}
pre{white-space:pre-wrap;font-size:15px}</style>
<h1>Vesky · Noir ou Fondu</h1>
<p>60 images de test par série. Les masques suivent trois scènes réelles sur un fond synthétique. Le test mesure le dessin, sans détection ni encodage. Tout reste sur cet appareil.</p>
<canvas id="screen"></canvas><p><button id="start">Relancer</button></p><pre id="result" aria-live="polite"></pre>
<script>
const input=${JSON.stringify(frames)};
const S={manual:[],frames:[]}, frameIndex=t=>t;
${code}
const screenCanvas=document.querySelector('canvas'), start=document.querySelector('button'), result=document.querySelector('pre');
async function bench(){
 start.disabled=true;
 result.textContent='Mesure en cours…';
 const scores=[];
 try{
 for(const width of [1280,1920]){
  const scale=width/1920,W=screenCanvas.width=S.W=width,H=screenCanvas.height=S.H=1080*scale;
  const ctx=screenCanvas.getContext('2d');
  const bg=document.createElement('canvas');bg.width=W;bg.height=H;
  const source=bg.getContext('2d'),g=source.createLinearGradient(0,0,W,H);
  g.addColorStop(0,'#61465f');g.addColorStop(.4,'#c69b72');g.addColorStop(1,'#305751');
  source.fillStyle=g; source.fillRect(0,0,W,H);
  for(let i=0;i<80;i++){source.fillStyle=i%2?'#ffffff30':'#00000035';source.fillRect(W*i/80,H*(i%7)/12,W/80,H);}
  S.frames=input.map(list=>list.map(([x,y,w,h,r])=>({x:x*scale,y:y*scale,w:w*scale,h:h*scale,corners:r?.map(v=>v*scale),track:{off:[]}})));
  const times={noir:[],fondu:[]};
  for(let round=0;round<6;round++){
   for(const style of (round%2?['fondu','noir']:['noir','fondu'])){
    S.style=style;
    await new Promise(r=>setTimeout(r,25));
    const begin=performance.now();
    for(let i=0;i<input.length;i++){ctx.drawImage(bg,0,0);paint(ctx,i,false);}
    ctx.getImageData(0,0,1,1);
    if(round)times[style].push((performance.now()-begin)/input.length);
   }
  }
  const median=a=>a.sort((x,y)=>x-y)[2].toFixed(2);
  scores.push(width+' px · médiane par image\\nNoir '+median(times.noir)+' ms · Fondu '+median(times.fondu)+' ms');
  result.textContent=scores.join('\\n\\n');
 }
 result.dataset.done='yes';
 }catch(e){result.textContent=String(e)}finally{start.disabled=false;}
}
start.onclick=bench;bench();
</script></html>`);
