import type {Point} from './dwell';
import {validPoint} from './dwell';
export type SmoothProfile='balanced'|'responsive'|'off';
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
export class GazeSmoother {
 private history:{p:Point;at:number}[]=[];
 private last:Point|null=null;
 private at:number|null=null;
 reset(){this.history=[];this.last=null;this.at=null;}
 filter(p:Point|null,now:number,width:number,height:number,profile:SmoothProfile):Point|null{
  if(!validPoint(p,width,height)||!Number.isFinite(now)){this.reset();return null;}
  if(profile==='off'){this.reset();return {...p};}
  if(this.at!==null&&(now<=this.at||now-this.at>650))this.reset();
  const normalized={x:p.x/width,y:p.y/height};
  if(!this.last||this.at===null){this.history=[{p:normalized,at:now}];this.last=normalized;this.at=now;return {...p};}
  const dt=now-this.at;
  this.history=[...this.history,{p:normalized,at:now}].filter(s=>now-s.at<=Math.max(220,Math.min(600,dt*2.5))).slice(-3);
  // A single large spike cannot move the median after a stable sequence.
  const goal=this.history.length<3?normalized:{x:median(this.history.map(s=>s.p.x)),y:median(this.history.map(s=>s.p.y))};
  const travel=Math.hypot(goal.x-this.last.x,goal.y-this.last.y);
  const speed=travel/(dt/1000);
  // Time-aware adaptive EMA: slower for fixation jitter, quicker for a
  // sustained movement. The result remains bounded by observed points.
  const base=profile==='balanced'?125:70;
  const tau=Math.max(24,base/(1+Math.min(5,speed)*1.8));
  const alpha=1-Math.exp(-dt/tau);
  this.last={x:this.last.x+(goal.x-this.last.x)*alpha,y:this.last.y+(goal.y-this.last.y)*alpha};
  this.at=now;
  return {x:this.last.x*width,y:this.last.y*height};
 }
}
