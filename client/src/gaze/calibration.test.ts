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

it('precise mode collects 2s and at least 16 samples after settle, equal target weighting',()=>{
 for(const recordLimit of [undefined,5]){
  const c=new Calibration(0,true,recordLimit,'precise');let t=0;let recorded=0;let result='';
  const counts:number[]=[];
  for(let i=0;i<TARGETS.length;i++){
   const p=targetPoint(i,1000,800);const start=t;
   for(let n=0;n<100;n++){t+=120;result=c.step(t,p,1000,800,()=>{recorded++;return true},(_target,samples)=>counts.push(samples.length));if(result!=='waiting')break;}
   expect(result).toBe(i===TARGETS.length-1?'passed':'next');
   expect(t-start).toBeGreaterThanOrEqual(3500);
   if(recordLimit&&i<TRAIN.length)expect(recorded).toBe((i+1)*5);
  }
  expect(counts).toHaveLength(9);expect(Math.min(...counts)).toBeGreaterThanOrEqual(16);
  expect(c.metrics.every(m=>m.count>=16)).toBe(true);
  if(recordLimit)expect(recorded).toBe(45);
 }
});
it('precise mode retries unstable training windows, never re-records WebGazer beyond five',()=>{
 const c=new Calibration(0,true,5,'precise');let records=0;let complete=0;let result='';
 for(let t=0;t<20000;t+=120){
  result=c.step(t,{x:Math.floor(t/120)%2?100:800,y:400},1000,800,()=>{records++;return true},()=>complete++);
  if(result==='failed')break;
 }
 expect(result).toBe('failed');expect(records).toBe(5);expect(complete).toBe(0);
 expect(c.failure).toContain('нестабильная');expect(c.quality?.accepted).toBe(false);expect(c.index).toBe(0);
});
it('precise validation keeps original thresholds and fails the first bad full verification window',()=>{
 const c=new Calibration(0,true,undefined,'precise');let t=0;let result='';
 for(let i=0;i<TARGETS.length;i++){
  const target=targetPoint(i,1000,800);
  const p=i===TRAIN.length?{x:target.x+180,y:target.y}:target;
  for(let n=0;n<100;n++){t+=120;result=c.step(t,p,1000,800,()=>{});if(result!=='waiting')break;}
 }
 expect(result).toBe('failed');expect(c.validation).toEqual([false,true,true,true]);expect(c.metrics[0].medianPx).toBe(180);
});

it('experiment compares exactly accepted held-out frames, cannot override failed baseline gate',()=>{
 for(const baselineFails of [true,false]){
  const c=new Calibration(0,true,undefined,'quick',true);let t=0,id=0,result='';const trained:(number|null)[][]=[];
  // Earlier invalidated frames must not be used by the experimental fit.
  for(let n=0;n<12;n++){t+=120;const p=targetPoint(0,1000,800);c.step(t,p,1000,800,()=>{},undefined,{frameId:++id,state:'collecting',estimate:null});}
  t+=120;c.step(t,null,1000,800,()=>{});
  const afterDropout=id;
  for(let i=0;i<TARGETS.length;i++){
   const target=targetPoint(i,1000,800),p=i===TRAIN.length&&baselineFails?{x:target.x+180,y:target.y}:target;
   const good={x:target.x/1000,y:target.y/800};
   const research=baselineFails?{left:good,right:good,fused:good}:null;
   for(let n=0;n<40;n++){
    t+=120;result=c.step(t,p,1000,800,()=>{},(_target,_samples,_index,ids)=>trained.push([...ids]),{frameId:++id,state:i<TRAIN.length?'collecting':'ready',estimate:i<TRAIN.length?null:research});
    if(result!=='waiting')break;
   }
  }
  expect(trained).toHaveLength(9);expect(trained[0].every(id=>id!==null&&id>afterDropout)).toBe(true);
  expect(c.researchMetrics).toHaveLength(4);
  expect(c.researchMetrics.every(m=>m.baseline.count===m.fused.count)).toBe(true);
  expect(c.researchMetrics.every(m=>m.fused.pass)).toBe(baselineFails);
  expect(result).toBe(baselineFails?'failed':'passed');
 }
});
