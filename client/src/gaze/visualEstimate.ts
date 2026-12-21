import {validPoint,type Point} from './dwell';
// Visual-only estimates disappear quickly, even when no new frame arrives.
// There is intentionally no conversion from this state back to gaze input.
export type VisualEstimate={point:Point;receivedAt:number;latencyMs:number;stale:boolean};
export const VISUAL_TTL_MS=1200;
export const MAX_VISUAL_AGE_MS=5000;
export function visualEstimate(point:Point|null,only:Point|undefined,latencyMs:number|undefined,now:number,width:number,height:number):VisualEstimate|null{
 const p=only??point;if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;
 const latency=latencyMs??0;
 if(!Number.isFinite(latency)||latency<0||latency>MAX_VISUAL_AGE_MS)return null;
 if(!only&&validPoint(p,width,height))return null; // fresh in-screen gets normal cursor
 return {point:p,receivedAt:now,latencyMs:latency,stale:!!only};
}
export function visualAge(v:VisualEstimate,now:number){return Math.max(0,Math.round(v.latencyMs+now-v.receivedAt));}
export function visualExpired(v:VisualEstimate,now:number){return now-v.receivedAt>=VISUAL_TTL_MS||visualAge(v,now)>MAX_VISUAL_AGE_MS;}
export function visualDirection(p:Point,width:number,height:number){
 const direction=[p.x<0?'слева':p.x>=width?'справа':'',p.y<0?'сверху':p.y>=height?'снизу':''].filter(Boolean).join(' и ');
 return direction?'Взгляд за пределами экрана: '+direction:null;
}
