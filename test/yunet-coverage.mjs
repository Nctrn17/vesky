import {S,raster} from './replay.mjs';
export function coverage(e){
  const boxes = S.frames[e.frame];
  const img = raster(boxes);
  // Refaire les seuls coins arrondis, sans chevauchement avec d'autres masques.
  for(const b of boxes){
    if (!b.corners) continue;
    const r=b.stable||b, x=Math.floor(r.x), y=Math.floor(r.y);
    const w=Math.ceil(r.w)+1, h=Math.ceil(r.h)+1;
    b.corners.forEach((rad,k)=>{
      for(let v=0;v<rad;v++) for(let u=0;u<rad;u++){
        if((rad-v-.5)**2+(rad-u-.5)**2 <= rad*rad) continue;
        const col=x+(k===0||k===3?u:w-1-u), row=y+(k<2?v:h-1-v);
        img[row*S.W+col]=0;
      }
    });
  }
  return e.faces.map(([x,y,w,h])=>{
    let total=0, covered=0;
    for(let i=Math.max(0,Math.floor(y));i<Math.min(S.H,y+h);i++)
      for(let j=Math.max(0,Math.floor(x));j<Math.min(S.W,x+w);j++){
        total++;
        covered+=img[i*S.W+j];
      }
    return covered>=total*.7;
  });
}
