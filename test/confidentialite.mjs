// Rejeu du rendu Canvas en taille native. Seulement des images masquées dans le dossier temporaire.
import {S,TRACK,clips,ref,recording,detections,buildTracks,shapeMasks} from './replay.mjs';
import {startChrome} from './chrome-local.mjs';
import {mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const dest=process.argv[3];
assert(dest,'Indiquer un dossier de travail hors du site');
const {run,close}=await startChrome(9377);
try {
  for(const [i,clip] of clips.entries()){
    const out=join(dest,String(i));
    if(existsSync(join(out,'ready.json')))continue;
    const entries=ref.filter(e=>e.clip+'.json'===clip);
    const quality=e=>e.faces.reduce((s,r)=>s+(r[2]>=40?Math.min(r[2],120):0),0);
    const e=entries.sort((a,b)=>quality(b)-quality(a))[0];
    const rows=detections(clip,null,recording(clip));
    buildTracks(rows);
    shapeMasks(S.frames,rows,TRACK.roundPadding);
    const start=e.frame;
    const frames=S.frames.slice(start,start+9).map(list=>list.map(b=>{
      const {x,y,w,h}=b.stable||b;
      return {x,y,w,h,corners:b.corners,track:{off:[]}};
    }));
    assert.equal(frames.length,9);
    mkdirSync(out,{recursive:true});
    await run(`
      const video=document.createElement('video');
      const response=await fetch(${JSON.stringify('test/reel/'+e.clip)});
      if(!response.ok)throw Error('clip');
      video.src=URL.createObjectURL(await response.blob());
      await new Promise((ok,fail)=>{video.onloadedmetadata=ok;video.onerror=fail});
      const {S,paint}=window.vesky;
      const W=video.videoWidth,H=video.videoHeight;
      if(W!==${S.W}||H!==${S.H})throw Error('dimensions');
      Object.assign(S,{W,H,frames:${JSON.stringify(frames)},manual:[],fps:30,kind:'video'});
      const c=document.createElement('canvas');c.width=W;c.height=H;
      const ctx=c.getContext('2d',{willReadFrequently:true});
      window.pair=async j=>{
        await new Promise((ok,fail)=>{video.onseeked=ok;video.onerror=fail;
          video.currentTime=(${start}+j+.1)/30;
          setTimeout(()=>fail(Error('seek timeout')),5000);
        });
        window.encoded=['noir','fondu'].map(style=>{
          S.style=style;
          ctx.drawImage(video,0,0);
          paint(ctx,(j+.5)/30,false);
          return c.toDataURL('image/png').split(',')[1];
        });
        return encoded.map(s=>s.length);
      };
      window.freeClip=()=>URL.revokeObjectURL(video.src);
    `);
    for(let j=0;j<9;j++){
      const lengths=await run('return await window.pair('+j+')');
      for(const [k,n] of lengths.entries()){
        let s='';
        for(let l=0;l<n;l+=500000)s+=await run('return encoded['+k+'].slice('+l+','+(l+500000)+')');
        writeFileSync(join(out,k+'-'+j+'.png'),Buffer.from(s,'base64'));
      }
    }
    await run('window.freeClip()');
    writeFileSync(join(out,'ready.json'),JSON.stringify({clip:e.clip,start}));
    console.log(i,start);
  }
} finally {close()}
