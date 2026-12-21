import type {Point} from './dwell';
import {validPoint} from './dwell';

/**
 * Diagnostic-only complementary estimate. CNN absolute coordinates anchor
 * low frequencies; same-frame consensual binocular displacement contributes
 * high frequencies. Constants are fixed ahead of held-out verification.
 * No inferred motion survives an invalid or discontinuous frame.
 */
export class ComplementaryGaze {
 private previous:{point:Point;relative:Point;time:number}|null=null;
 reset(){this.previous=null;}
 update(absolute:Point|null,relative:Point|null,now:number,width:number,height:number):Point|null{
  const valid=(p:Point|null):p is Point=>validPoint(p,width,height);
  if(!valid(absolute)||!valid(relative)||!Number.isFinite(now)){this.reset();return null;}
  const old=this.previous;
  if(!old){this.previous={point:absolute,relative,time:now};return {...absolute};}
  const dt=now-old.time,min=Math.min(width,height);
  if(dt<=0||dt>350){this.reset();return null;}
  const delta={x:relative.x-old.relative.x,y:relative.y-old.relative.y};
  if(Math.hypot(delta.x,delta.y)>.25*min){this.reset();return null;}
  const predicted={x:old.point.x+delta.x,y:old.point.y+delta.y};
  if(!valid(predicted)||Math.hypot(predicted.x-absolute.x,predicted.y-absolute.y)>.25*min){this.reset();return null;}
  const a=1-Math.exp(-dt/240);
  const point={x:predicted.x+a*(absolute.x-predicted.x),y:predicted.y+a*(absolute.y-predicted.y)};
  if(!valid(point)){this.reset();return null;}
  this.previous={point,relative,time:now};
  return point;
 }
}
