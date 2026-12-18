// node outils/dev-server.mjs puis node test/stabilite.mjs
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { startChrome } from './chrome-local.mjs';

const { run, send, close } = await startChrome(9349);
try {
  const tests = await run(`
    const {S, stabilizeEdges, maskDensity} = window.vesky;
    const rect = x => ({x, y:5, w:60, h:40});
    const dip = [10,11,11,10].map(rect), slide = [10,11,12,13].map(rect);
    stabilizeEdges(dip); stabilizeEdges(slide);
    const track = {off:[]};
    Object.assign(S,{kind:'video',fps:30,W:640,H:360,duration:.1,manual:[]});
    const left = {x:0,y:0,w:319,h:359,track};
    const right = {...left,x:320};
    S.frames = [[left,left],[left,right],[{...left,x:-160}]];
    const horizontal = maskDensity();
    track.off = [{from:1,off:true}];
    const removed = maskDensity();
    track.off = [];
    S.W = 360; S.H = 640;
    S.frames = S.frames.map(row=>row.map(r=>({x:r.y,y:r.x,w:r.h,h:r.w,track})));
    const vertical = maskDensity();
    S.manual = [{cx:.5,cy:.5,size:2,t0:0,t1:.03}];
    const manual = maskDensity();
    return {dip:dip.map(r=>(r.stable||r).x),slide:slide.some(r=>r.stable),
      counts:[...horizontal.counts],peak:horizontal.peak,removed:[...removed.counts],
      portrait:[...vertical.counts],manual:[...manual.counts]};`);
  assert.deepEqual(tests, {dip:[10,10,10,10],slide:false,counts:[1152,2304,576],peak:1,
    removed:[1152,0,0],portrait:[1152,2304,576],manual:[2304,2304,576]});

  await send('Page.reload');
  await new Promise(resolve=>setTimeout(resolve,1000));
  await run(`
    const $ = id=>document.getElementById(id);
    while (!window.vesky || $('file').disabled) await new Promise(r=>setTimeout(r,100));
    const blob = await (await fetch('test/test2.mp4')).blob(), files = new DataTransfer();
    files.items.add(new File([blob],'test2.mp4',{type:'video/mp4'}));
    $('file').files = files.files; $('file').dispatchEvent(new Event('change'));
    while ($('s-review').hidden && $('fatal').hidden) await new Promise(r=>setTimeout(r,150));
    if ($('s-review').hidden) throw Error($('fatal').textContent);
    await new Promise(r=>setTimeout(r,400));`);
  for (const [width,height] of [[360,740],[1024,720],[720,360]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await new Promise(resolve=>setTimeout(resolve,250));
    const layout = await run(`
      const $=id=>document.getElementById(id);
      return { w:document.body.scrollWidth, h:document.body.scrollHeight,
        stage:$('stage').clientHeight, track:$('tracks').clientWidth, active:!$('densityPeak').disabled };`);
    console.log(width,height,layout);
    assert.ok(layout.w<=width && layout.stage>height*.4 && layout.track>80 && layout.active);
    if (process.env.SHOTS) {
      const shot = await send('Page.captureScreenshot',{format:'png'});
      writeFileSync('test/densite-'+width+'.png', Buffer.from(shot.result.data,'base64'));
    }
  }
  const jump = await run(`
    const {S,frameIndex}=window.vesky, $=id=>document.getElementById(id);
    const tr={id:99990,off:[],lastIdx:65,dets:new Map([[65,{}]])};
    S.frames[65].push({x:0,y:0,w:S.W,h:S.H,track:tr});
    S.tracks.push(tr);
    window.dispatchEvent(new Event('resize'));
    $('densityPeak').click();
    await new Promise(r=>setTimeout(r,700));
    return [frameIndex(S.t),$('densityNow').textContent,S.playing, tr.off.length];`);
  assert.deepEqual(jump,[65,'≈ 100 %',false,0]);
  await send('Emulation.setDeviceMetricsOverride',{width:320,height:680,deviceScaleFactor:1,mobile:false});
  const zone=await run(`
    const {S,frameIndex,rejudge}=window.vesky, $=id=>document.getElementById(id);
    S.found=Array.from({length:90},(_,i)=>({
      i,j:i,small:true,found:([25,26,65,66].includes(i)?
        [{x:i<40?50:110,y:80,w:40,h:48,s:.7,cf:true}]:[])
    }));
    rejudge({});
    if(S.tracks.length!==2)throw Error('Deux pistes attendues');
    S.reviewMoves[40]={x:30,y:0};
    S.reviewMoves[41]={x:30,y:0};
    S.sel={track:S.tracks[1]};
    $('time').value=65.5/S.fps;
    $('time').dispatchEvent(new Event('input'));
    const wait=()=>new Promise(r=>setTimeout(r,500));
    await wait();
    const button=$('sameZone');
    const before=[button.hidden,button.textContent,document.body.scrollWidth<=320];
    button.click(); await wait();
    const prev=[frameIndex(S.t),S.sel?.track===S.tracks[0],button.textContent];
    button.click(); await wait();
    return {before,prev,next:[frameIndex(S.t),S.sel?.track===S.tracks[1]],off:S.tracks.map(t=>t.off.length)};
  `);
  assert.deepEqual(zone,{before:[false,'← Même zone',true],prev:[26,true,'Même zone →'],next:[65,true],off:[0,0]});
  console.log('OK, même zone avec déplacement de caméra et pistes indépendantes');
  console.log('OK, stabilité, densité et saut au pic');
} finally { close(); }
