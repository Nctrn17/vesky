// Avec outils/dev-server.mjs. Les comparaisons restent dans test/rendu (ignoré).
import {S,TRACK,clips,recording,detections,buildTracks,shapeMasks} from './replay.mjs';
import {startChrome} from './chrome-local.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const out='test/rendu';
mkdirSync(out,{recursive:true});
const movie=process.argv.includes('--film');
const {run,close}=await startChrome(movie?9372:9373);
const variants=movie?['noir','fondu']:['noir','ovale','ardoise','ton','fondu'];
const timings=variants.map(()=>[]);
const selected=clips.filter(c=>/^(01-2018|11-Governor|14-Jovem|16-New-Year|26-School|63-Ganga)/.test(c));
try {
  assert.equal(selected.length,6);
  let frame=0;
  for(const clip of selected){
    if(movie&&!/^(01-|16-|26-)/.test(clip))continue;
    const rows=detections(clip,null,recording(clip));
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);
    const frames=S.frames.map(list=>list.map(b=>({...b.stable||b,corners:b.corners,track:{off:[]}})));
    const path='test/reel/'+clip.slice(0,-5);
    await run(`
      const video=document.createElement('video');
      const response=await fetch(${JSON.stringify(path)});
      if(!response.ok)throw Error('clip absent');
      video.src=URL.createObjectURL(await response.blob());
      await new Promise((ok,fail)=>{video.onloadedmetadata=ok;video.onerror=fail});
      const {S,paint}=window.vesky;
      const W=video.videoWidth,H=video.videoHeight;
      if(W!==${S.W}||H!==${S.H})throw Error('taille');
      Object.assign(S,{W,H,frames:${JSON.stringify(frames)},manual:[],fps:30,kind:'video'});
      function canvas(w,h){
        const c=document.createElement('canvas');c.width=w;c.height=h;
        return c.getContext('2d',{willReadFrequently:true});
      }
      const movie=${movie};
      const ctx=canvas(W,H),compare=canvas(1920,movie?600:720);
      const coverage=canvas(W,H);
      const still=canvas(W,H);
      const tiny=canvas(40,23);
      if(movie){
        compare.fillStyle='#151516';compare.fillRect(0,0,1920,600);
        compare.font='bold 27px sans-serif';compare.fillStyle='#fafafa';
        compare.fillText('Vesky     /     Noir',26,40);
        compare.fillStyle='#e4ff3a';
        compare.fillText('Vesky     /     Fondu',986,40);
      } else {
        compare.fillStyle='#151516';compare.fillRect(1280,360,640,360);
        compare.font='bold 30px sans-serif';compare.fillStyle='#e4ff3a';
        compare.fillText('Vesky     /     Essais de rendu',1320,480);
        compare.font='21px sans-serif';compare.fillStyle='white';
        compare.fillText('Les cinq rendus utilisent les mêmes détections.',1320,538);
        compare.fillText('Fondu reprend les couleurs autour des masques.',1320,575);
      }
      window.renderTest=async (j,save)=>{
        video.currentTime=(j+.1)/30;
        await new Promise((ok,fail)=>{video.onseeked=ok;video.onerror=fail});
        const list=S.frames[j];
        const stats=[];
        still.drawImage(video,0,0);
        const source=still.getImageData(0,0,W,H);
        coverage.clearRect(0,0,W,H);
        S.style='noir';
        paint(coverage,(j+.5)/30,false);
        const mask=coverage.getImageData(0,0,W,H).data;
        const edges=[];
        let area=0;
        for(let i=3;i<mask.length;i+=4){
          if(mask[i]!==255)continue;
          area++;
          if(i>=11 && (i>>2)%W>=2 && !mask[i-8])edges.push(i-3);
        }
        for(const [k,style] of ${JSON.stringify(variants)}.entries()){
          S.style=style;
          ctx.putImageData(source,0,0);
          ctx.getImageData(0,0,1,1);
          const start=performance.now();
          paint(ctx,(j+.5)/30,false);
          if(style==='ovale'){
            ctx.fillStyle='black';
            for(const r of list){
              ctx.beginPath();
              ctx.ellipse(r.x+r.w/2,r.y+r.h/2,.70711*r.w,.70711*r.h,0,0,2*Math.PI);
              ctx.fill();
            }
          }
          if(style==='ardoise'){
            const grad=ctx.createLinearGradient(0,0,0,H);
            grad.addColorStop(0,'#67737a');grad.addColorStop(1,'#22272c');
            ctx.fillStyle=grad;
            for(const r of list){
              if(r.corners){ctx.beginPath();ctx.roundRect(r.x,r.y,r.w,r.h,r.corners);ctx.fill();}
              else ctx.fillRect(r.x,r.y,r.w,r.h);
            }
          }
          if(style==='ton'){
            ctx.fillStyle='#555859';ctx.beginPath();
            for(const r of list)ctx.rect(Math.floor(r.x),Math.floor(r.y),Math.ceil(r.w)+1,Math.ceil(r.h)+1);
            ctx.fill();
            tiny.imageSmoothingQuality='medium';
            tiny.drawImage(ctx.canvas,0,0,40,23);
            ctx.save();ctx.clip();ctx.drawImage(tiny.canvas,0,0,W,H);ctx.restore();
          }
          // Forcer la matérialisation du canevas, hors décodage vidéo.
          ctx.getImageData(0,0,1,1);
          const ms=performance.now()-start;
          const p=ctx.getImageData(0,0,W,H).data;
          if(movie)compare.drawImage(ctx.canvas,k*960,60,960,540);
          else {
            const x=(k%3)*640,y=Math.floor(k/3)*360;
            compare.drawImage(ctx.canvas,x,y,640,360);
            compare.fillStyle='black';compare.fillRect(x,y,135,32);
            compare.font='bold 17px sans-serif';compare.fillStyle='white';
            compare.fillText(['Noir','Ovale','Ardoise','Gris local','Fondu'][k],x+10,y+22);
          }
          let sum=0;
          const light=i=>.299*p[i]+.587*p[i+1]+.114*p[i+2];
          for(const i of edges)sum+=Math.abs(light(i)-light(i-8));
          let pixels=area;
          if(style==='ovale'){
            for(const r of list){
              coverage.beginPath();
              coverage.ellipse(r.x+r.w/2,r.y+r.h/2,.70711*r.w,.70711*r.h,0,0,2*Math.PI);
              coverage.fill();
            }
            const oval=coverage.getImageData(0,0,W,H).data;
            pixels=0;
            for(let i=3;i<oval.length;i+=4)if(oval[i]===255)pixels++;
          }
          stats.push([ms,sum,edges.length,100*pixels/(W*H)]);
        }
        return {stats,jpg:save?compare.canvas.toDataURL('image/jpeg',.92).split(',')[1]:null};
      };
      window.releaseVideo=()=>URL.revokeObjectURL(video.src);
    `);
    for(const j of (movie?Array.from({length:90},(_,i)=>i+45):[15,30,60,90,120,150,180,210])){
      const {stats,jpg}=await run('return await window.renderTest('+j+','+(movie||[60,120,180].includes(j))+')');
      if(j!==15)stats.forEach((s,k)=>timings[k].push(s));
      if(jpg)writeFileSync(out+'/'+(movie?'film-'+frame++:clip.slice(0,2)+'-'+j)+'.jpg',Buffer.from(jpg,'base64'));
    }
    await run('window.releaseVideo()');
    console.log(clip.slice(0,15),'OK');
  }
  console.table(timings.map((rows,i)=>{
    const ms=rows.map(r=>r[0]).sort((a,b)=>a-b);
    const total=k=>rows.reduce((s,r)=>s+r[k],0);
    return {style:variants[i],frames:rows.length,median:ms[ms.length>>1],p95:ms[Math.floor(.95*ms.length)],
      edge:i===1&&!movie?null:total(1)/total(2),baseArea:total(3)/rows.length};
  }));
} finally { close(); }
