// Classement de la version 2026-12-16.5
export function reference(t,rows) {
  let confirmations=0, prev;
  for(const [j,d] of t.dets){
    if(prev!==d && d.cf && rows[j]?.guards?.some(p=>
      Math.abs(p.x+p.w/2-d.x-d.w/2)<d.w/2 && Math.abs(p.y+p.h/2-d.y-d.h/2)<d.h/2)) confirmations++;
    prev=d;
  }
  const values = [...t.dets.values()];
  const n = new Set(values).size;
  const score = Math.max(...values.map(d => d.s));
  const width = Math.max(...values.map(d => d.w));
  const weak = values.filter(d => d.weak).length;
  const priority = n === 1 || (n <= 12 && score <= .66484) ||
    (n >= 13 && n <= 34 && weak / values.length > .28348);
  const duration = Math.min(30, values.length + t.leading + t.trailing + 2);
  return width**2 * (1-score)**3 * duration * (priority?2:1)/(1+4*confirmations);
}
