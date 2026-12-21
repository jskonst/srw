import {it,expect} from 'vitest';
import {ComplementaryGaze} from './complementary';
it('uses consensual relative motion without importing binocular absolute bias; converges to CNN',()=>{
 const f=new ComplementaryGaze();
 expect(f.update({x:400,y:400},{x:600,y:450},0,1000,800)).toEqual({x:400,y:400});
 const p=f.update({x:400,y:400},{x:680,y:450},50,1000,800)!;
 expect(p.x).toBeGreaterThan(450);expect(p.x).toBeLessThan(480);
 for(let t=100;t<=1600;t+=50)f.update({x:460,y:400},{x:680,y:450},t,1000,800);
 expect(f.update({x:460,y:400},{x:680,y:450},1650,1000,800)!.x).toBeCloseTo(460,0);
});
it('resets for disagreement/missing estimates, stale gaps, jumps and offscreen predictions',()=>{
 const f=new ComplementaryGaze(),a={x:300,y:300},b={x:400,y:400};
 expect(f.update(a,b,0,1000,800)).toEqual(a);
 expect(f.update(a,null,60,1000,800)).toBeNull();
 expect(f.update(a,b,120,1000,800)).toEqual(a);
 expect(f.update(a,b,500,1000,800)).toBeNull();
 expect(f.update(a,b,560,1000,800)).toEqual(a);
 expect(f.update(a,{x:800,y:400},610,1000,800)).toBeNull();
 expect(f.update(a,{x:-1,y:400},660,1000,800)).toBeNull();
});
