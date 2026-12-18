// Lancer outils/dev-server.mjs puis node test/yunet-compact.mjs [clips locaux...]
import { startChrome } from './chrome-local.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {run,close}=await startChrome(9362);
try {
  const paths=process.argv.slice(2);
  const candidate=process.env.YUNET_CANDIDATE
    ? readFileSync(process.env.YUNET_CANDIDATE).toString('base64') : '';
  if(!paths.length) paths.push('test/test2.mp4');
  const results=await run(`
    const ort=await import('/vendor/ort/ort.wasm.min.mjs');
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=new URL('/vendor/ort/',location.href).href;
    const sessions=[];
    const candidate='${candidate}';
    const models=candidate ? ['/models/yunet.onnx',Uint8Array.from(atob(candidate),c=>c.charCodeAt(0))]
      : ['/models/yunet-complet.onnx','/models/yunet.onnx'];
    for(const url of models){
      sessions.push(await ort.InferenceSession.create(url,{executionProviders:['wasm']}));
    }
    const names=sessions[1].outputNames;
    if(names.length!==9||sessions[0].outputNames.length!==(candidate?9:12))throw Error('Sorties inattendues');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    const rows=[];
    for(const path of ${JSON.stringify(paths)}){
      const response=await fetch(path);
      if(!response.ok)throw Error(path);
      const v=document.createElement('video');
      v.src=URL.createObjectURL(await response.blob());
      await new Promise((ok,fail)=>{v.onloadedmetadata=ok;v.onerror=fail});
      for(const size of [640,1280,1920]){
        const w=canvas.width=size,h=canvas.height=Math.ceil(size*9/16/32)*32;
        const buffer=new Float32Array(3*w*h);
        const feeds={input:new ort.Tensor('float32',buffer,[1,3,h,w])};
        const ms=[[],[]],bytes=[0,0];
        for(let i=0;i<8;i++){
          await new Promise((ok,fail)=>{v.onseeked=ok;v.onerror=fail;v.currentTime=v.duration*(i+1)/10});
          ctx.drawImage(v,0,0,w,h);
          const pixels=ctx.getImageData(0,0,w,h).data;
          for(let k=0;k<w*h;k++)for(let c=0;c<3;c++)buffer[k+c*w*h]=pixels[k*4+2-c];
          const outs=[];
          for(const j of (i%2?[1,0]:[0,1])){
            const t=performance.now();
            outs[j]=await sessions[j].run(feeds);
            if(i>=2)ms[j].push(performance.now()-t);
            bytes[j]=Object.values(outs[j]).reduce((n,tensor)=>n+tensor.data.byteLength,0);
          }
          for(const name of names){
            const a=outs[0][name].data,b=outs[1][name].data;
            if(candidate && name==='obj_8'){
              if(!b.every(Number.isFinite)||!b.some((x,k)=>x!==a[k]))throw Error('Poids inattendus');
              continue;
            }
            if(a.length!==b.length||!a.every((x,k)=>x===b[k]))throw Error(path+' '+name);
          }
        }
        rows.push({size,ms,bytes});
      }
      URL.revokeObjectURL(v.src);
    }
    return rows;
  `);
  assert.equal(results.length,paths.length*3);
  for(const size of [640,1280,1920]){
    const rows=results.filter(r=>r.size===size);
    const median=[0,1].map(k=>{
      const ms=rows.flatMap(row=>row.ms[k]).sort((a,b)=>a-b);
      return (ms[ms.length/2-1]+ms[ms.length/2])/2;
    });
    console.log({size,median,bytes:rows[0].bytes,comparisons:rows.length*8,identicalOutputs:candidate?8:9});
  }
} finally {close();}
