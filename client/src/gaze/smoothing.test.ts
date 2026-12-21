import {it,expect} from 'vitest';
import {GazeSmoother} from './smoothing';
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
