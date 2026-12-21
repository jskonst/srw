import {it,expect} from 'vitest';
import {GazeSmoother} from './smoothing';
import {Dwell,guardedHit,type Point} from './dwell';
it('suppresses an isolated spike but responds to sustained movement',()=>{
 const f=new GazeSmoother();const p=(x:number,t:number)=>f.filter({x,y:500},t,1000,1000,'balanced')!;
 p(500,0);p(502,40);p(499,80);
 expect(p(900,120).x).toBeLessThan(520);
 p(900,160);const moved=p(900,200);
 expect(moved.x).toBeGreaterThan(700);
});
it('resets for invalid, offscreen, stale and backwards samples',()=>{
 const f=new GazeSmoother();
 f.filter({x:100,y:100},0,1000,1000,'balanced');
 expect(f.filter(null,30,1000,1000,'balanced')).toBeNull();
 expect(f.filter({x:800,y:800},40,1000,1000,'balanced')).toEqual({x:800,y:800});
 expect(f.filter({x:100,y:100},900,1000,1000,'balanced')).toEqual({x:100,y:100});
 expect(f.filter({x:-1,y:5},910,1000,1000,'balanced')).toBeNull();
 expect(f.filter({x:500,y:500},920,1000,1000,'off')).toEqual({x:500,y:500});
});

it('also rejects an isolated spike at eight camera measurements per second',()=>{
 const f=new GazeSmoother();const p=(x:number,t:number)=>f.filter({x,y:500},t,1000,1000,'balanced')!;
 p(500,0);p(501,120);p(499,240);
 expect(p(900,360).x).toBeLessThan(520);
});

it('smooths a WebEyeTrack-rate synthetic spike but breaks dwell using original movement',()=>{
 const f=new GazeSmoother(),d=new Dwell();
 const classify=(p:Point|null)=>p===null?null:p.x<300?'neutral':p.x<700?'drink':'other';
 const feed=(x:number|null,t:number)=>{
  const raw=x===null?null:{x,y:500};
  const filtered=f.filter(raw,t,1000,1000,'balanced');
  return {filtered,state:d.feed(guardedHit(filtered,raw,1000,1000,classify),t,1500)};
 };
 for(let t=0;t<=420;t+=70)feed(200,t);
 for(let t=490;t<=1890;t+=70)feed(500,t);
 const spike=feed(900,1960);
 expect(spike.filtered!.x).toBeLessThan(520);
 expect(spike.state.target).toBeNull();
 expect(spike.state.activation).toBeNull();
 expect(feed(500,2030).state.progress).toBe(0);
 expect(feed(500,2450).state.activation).toBeNull();
 expect(feed(null,2520).state.target).toBeNull();
 expect(feed(500,2590).filtered).toEqual({x:500,y:500});
});
