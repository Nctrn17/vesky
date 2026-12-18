import {S,buildTracks,clips,detections,shapeMasks} from './replay.mjs';
import {startChrome} from './chrome-local.mjs';
import fs from 'node:fs';
const {run,close}=await startChrome(9356);
try{
 for(const [prefix,j] of [['11-Governor',95],['14-Jovem',169],['26-School',78]]){
 const clip=clips.find(c=>c.startsWith(prefix)),rows=detections(clip);
 buildTracks(rows);shapeMasks(S.frames,rows,.06);
 const boxes=S.frames[j].map(r=>({...r,track:{off:[]}}));
 const target=boxes.filter(b=>b.corners).sort((a,b)=>Math.max(...b.corners)-Math.max(...a.corners))[0];
 if(!target)continue;
 const path=clip.slice(0,-5);
 const data=await run(`
 const {S,paint}=window.vesky, v=document.createElement('video');
 const response=await fetch('test/reel/'+${JSON.stringify(path)});
 if (!response.ok) throw Error(response.statusText);
 v.src=URL.createObjectURL(await response.blob());
 await new Promise((ok,fail)=>{v.onerror=fail;v.onloadedmetadata=()=>v.currentTime=${j}/30;v.onseeked=ok});
 const boxes=${JSON.stringify(boxes)},b=${JSON.stringify(target)};
 const W=${S.W}, H=${S.H};
 Object.assign(S,{W,H,frames:[boxes],manual:[],style:'noir',duration:1,fps:30});
 const can=document.createElement('canvas'),result=document.createElement('canvas');
 can.width=W;can.height=H;
 const ctx=can.getContext('2d'),out=result.getContext('2d');
 const size=Math.min(W,H,Math.ceil(Math.max(b.w,b.h)*1.6));
 const x=Math.min(W-size,Math.max(0,Math.floor(b.x+(b.w-size)/2)));
 const y=Math.min(H-size,Math.max(0,Math.floor(b.y+(b.h-size)/2)));
 result.width=906;result.height=450;
 for(let k=1;k>=0;k--){
 ctx.drawImage(v,0,0,W,H);
 if(!k)for(const box of boxes)delete box.corners;
 paint(ctx,0,false);
 out.drawImage(can,x,y,size,size,k*456,0,450,450);
 }
 URL.revokeObjectURL(v.src);
 return result.toDataURL('image/png').split(',')[1];`);
 const out='test/formes-'+prefix+'.png';fs.writeFileSync(out,Buffer.from(data,'base64'));console.log(out)
 }
}finally{close()}
