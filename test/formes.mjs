// Lancer node outils/dev-server.mjs puis node test/formes.mjs
import assert from 'node:assert/strict';
import { startChrome } from './chrome-local.mjs';

const {run, close} = await startChrome(9355);
try {
  const tests = await run(`
    const {S,rejudge,paint,inMask,maskDensity} = window.vesky;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const W = canvas.width = 640, H = canvas.height = 360;
    Object.assign(S,{W,H,kind:'video',fps:30,duration:1,manual:[],style:'noir',sel:null});
    const face = {x:240,y:80,w:136,h:175,s:.9,cf:true};
    function scan(d, confirm=true, n=30) {
      S.found = Array.from({length:n}, (_,i) => ({
        i,j:i,small:i%2===0,found:confirm&&i%2===0 ? [{...d},{...d,cf:false}] : [{...d}]
      }));
      rejudge({});
      return S.frames[Math.floor(n/2)][0];
    }
    const b = scan(face);
    const r = b.stable||b, x = Math.floor(r.x), y = Math.floor(r.y);
    const t = .5;
    const draw = (color) => {
      ctx.fillStyle=color;
      ctx.fillRect(0,0,W,H);
      paint(ctx,t,false);
      return ctx.getImageData(0,0,W,H).data;
    };
    const image=draw('#fff');
    const corner=image[(y*W+x)*4];
    const hit=inMask(b,x+.5,y+.5);
    const center=inMask(b,300,150);
    const rounded=maskDensity().counts[15];
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#f00';
    ctx.fillRect(face.x-3,face.y-3,face.w+6,face.h+6);
    paint(ctx,t,false);
    const second=ctx.getImageData(0,0,W,H).data;
    const identical=image.every((v,i)=>v===second[i]);
    const old=b.corners;
    b.corners=undefined;
    const square=maskDensity().counts[15];
    b.corners=old;
    const changes=S.frames.map(f=>f[0].corners?.[0]||0);
    function ambiguous(change) {
      scan(face);
      S.found.forEach(({found},i) => change(found,i));
      rejudge({});
      return S.frames[15].every(b=>!b.corners);
    }
    const motion=ambiguous((found,i)=>found.forEach(d=>d.x=100+25*(i%10)));
    const nearby=ambiguous(found=>found.push({...face,x:386}));
    const disagree=ambiguous(found=>{if(found[1])found[1].x+=60;});
    const guarded = [scan(face,false),scan({...face,s:.31}),scan({...face,x:0}),
      scan({...face,w:95,h:175}),
      scan({...face,w:20,h:30}),scan(face,true,1)].every(b=>!b?.corners);
    S.frames=Array.from({length:30},()=>[]);
    S.manual=[{cx:.5,cy:.5,size:.5,t0:0,t1:1}];
    const manual=draw('#fff')[(90*W+230)*4];
    return {corner,hit,center,identical,rounded,square,changes,guarded,manual,motion,nearby,disagree};
  `);
  console.log(tests);
  assert.ok(tests.corner===255 && !tests.hit && tests.center && tests.identical);
  assert.ok(tests.rounded<tests.square && tests.guarded && tests.manual===0);
  assert.ok(tests.motion && tests.nearby && tests.disagree);
  assert.ok(tests.changes.every((v,i,a)=>!i || Math.abs(v-a[i-1])<=8));
} finally { close(); }
