import {it,expect} from 'vitest';
import {Calibration,TARGETS,TRAIN,REQUIRED_SAMPLES,targetPoint,validationPass,TARGET_TIMEOUT} from './calibration';
it('passes only after all training and independent validation points',()=>{
 const c=new Calibration(0);let t=0;let recorded=0;let result='';
 for(let i=0;i<TARGETS.length;i++){
   const p=targetPoint(i,1000,800);
   for(let n=0;n<30;n++){t+=120;result=c.step(t,p,1000,800,()=>recorded++);if(result!=='waiting')break;}
   expect(result).toBe(i===TARGETS.length-1?'passed':'next');
 }
 expect(c.validation).toEqual([true,true,true,true]);expect(recorded).toBeGreaterThan(TRAIN.length*REQUIRED_SAMPLES);
});
it('rejects insufficient, bad, or inconsistent samples',()=>{
 expect(validationPass([0,0],800)).toBe(false);
 expect(validationPass(Array(12).fill(20),800)).toBe(true);
 expect(validationPass(Array(12).fill(500),800)).toBe(false);
 expect(validationPass([0,0,0,0,0,0,0,0,500,500,500,500],800)).toBe(false);
 expect(validationPass(Array(12).fill(NaN),800)).toBe(false);
});
it('does not advance from missing gaze and times out',()=>{
 const c=new Calibration(0);
 for(let t=0;t<TARGET_TIMEOUT;t+=100)expect(c.step(t,null,1000,800,()=>{})).toBe('waiting');
 expect(c.index).toBe(0);
 expect(c.step(TARGET_TIMEOUT+1,null,1000,800,()=>{})).toBe('failed');
});
it('does not pass if validation gaze is wrong or frozen',()=>{
 const c=new Calibration(0);let t=0;let result='';
 for(let i=0;i<TARGETS.length;i++){
  const p=i<TRAIN.length?targetPoint(i,1000,800):{x:500,y:400};
  for(let n=0;n<30;n++){t+=120; result=c.step(t,p,1000,800,()=>{});if(result!=='waiting')break;}
 }
 expect(result).toBe('failed');
});

it('balances WebGazer records to 45 across 9 targets, never trains on validation',()=>{
 const c=new Calibration(0,true,5);let t=0;let recorded=0;let result='';
 for(let i=0;i<TARGETS.length;i++){
   const p=i<TRAIN.length?{x:-10,y:100}:targetPoint(i,1000,800);
   for(let n=0;n<40;n++){t+=120;result=c.step(t,p,1000,800,()=>{recorded++;return true});if(result!=='waiting')break;}
   expect(result).toBe(i===TARGETS.length-1?'passed':'next');
   expect(recorded).toBe(Math.min(i+1,TRAIN.length)*5);
 }
 expect(recorded).toBe(45);
});
it('does not pass the training target when upstream recorded no eye features',()=>{
 const c=new Calibration(0,true,5);
 for(let t=0;t<4000;t+=120)expect(c.step(t,{x:200,y:200},1000,800,()=>false)).toBe('waiting');
 expect(c.recorded).toBe(0);
 expect(c.index).toBe(0);
});
