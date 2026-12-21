import {it,expect} from 'vitest';
import {fitAffine,applyAffine,representative} from './affine';
import {TRAIN,VERIFY,Calibration,targetPoint} from './calibration';
it('recovers affine calibration from 9 separate normalized targets and predicts held-out points',()=>{
 const raw=(x:number,y:number)=>({x:.2+.6*x+.1*y,y:.1+.05*x+.7*y});
 const fit=fitAffine(TRAIN.map(([x,y])=>({raw:raw(x,y),target:{x,y}})));
 for(const [x,y] of VERIFY){const v=applyAffine(fit,raw(x,y));expect(v.x).toBeCloseTo(x,2);expect(v.y).toBeCloseTo(y,2);}
});
it('rejects frozen, collinear, corrupt and missing samples',()=>{
 const pairs=TRAIN.map(([x,y])=>({raw:{x:.5,y:.5},target:{x,y}}));
 expect(()=>fitAffine(pairs)).toThrow();
 expect(()=>fitAffine(pairs.map((p,i)=>({...p,raw:{x:i*.02,y:i*.02}})))).toThrow();
 expect(()=>fitAffine(pairs.slice(1))).toThrow();
 expect(()=>representative([{x:NaN,y:0}])).toThrow();
 expect(representative([{x:1,y:5},{x:2,y:4},{x:50,y:-100}])).toEqual({x:2,y:4});
});
it('raw out-of-screen estimates can train but never pass independent validation',()=>{
 const c=new Calibration(0,true);
 let t=0,trained=0,result='';
 for(let i=0;i<TRAIN.length;i++){
  for(let n=0;n<40;n++){t+=120;result=c.step(t,{x:-20,y:600},1000,800,()=>{},(_target,samples)=>{expect(samples.length).toBeGreaterThanOrEqual(9);trained++;});if(result!=='waiting')break;}
  expect(result).toBe('next');
 }
 expect(trained).toBe(9);
 for(let n=0;n<40;n++){t+=120;expect(c.step(t,{x:-20,y:600},1000,800,()=>{})).toBe('waiting');}
 expect(c.index).toBe(9);
});
it('completed target callback sees only uninterrupted samples, failed fit blocks validation',()=>{
 const c=new Calibration(0,true);let t=0;let complete=0;
 for(;t<1400;t+=120)c.step(t,{x:20,y:30},1000,800,()=>{});
 c.step(t+120,null,1000,800,()=>{});
 for(let n=0;n<30;n++){t+=150;const r=c.step(t,{x:10,y:15},1000,800,()=>{},(_target,samples)=>{complete++;expect(samples.every(p=>p.x===10)).toBe(true);throw Error('degenerate');});if(r==='failed')break;}
 expect(complete).toBe(1);expect(c.index).toBe(0);expect(c.failure).toBe('degenerate');
});
