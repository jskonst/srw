import {it,expect} from 'vitest';
import {irisFeature,bothEyeFeatures,fitBinocular,estimateBinocular,BinocularExperiment,compareMethod,type BinocularTarget} from './binocular';
import {TRAIN} from './calibration';
const synthetic=(angle=0,width=640,height=480)=>{
 const points=Array.from({length:478},()=>({x:.5,y:.5}));
 const set=(i:number,x:number,y:number,offset:number)=>{
  points[i]={x:(offset+x*Math.cos(angle)-y*Math.sin(angle))/width,y:(200+x*Math.sin(angle)+y*Math.cos(angle))/height};
 };
 for(const [corners,iris,offset] of [[[362,263],[473,474,475,476,477],400],[[33,133],[468,469,470,471,472],240]] as const){
  set(corners[0],-25,0,offset);set(corners[1],25,0,offset);set(iris[0],5,4,offset);
  [[10,4],[5,9],[0,4],[5,-1]].forEach(([x,y],i)=>set(iris[i+1],x,y,offset));
 }
 return points;
};
it('pixel correct iris local axes invariant to roll/scale and rejects closed/missing iris',()=>{
 for(const a of [0,.5,-.4]){
  const lm=synthetic(a);const f=irisFeature(lm,'left',640,480)!;
  expect(f.x).toBeCloseTo(.1);expect(f.y).toBeCloseTo(.08);
  expect(bothEyeFeatures(lm,640,480,false)).toBeNull();
  expect(bothEyeFeatures(lm.slice(0,473),640,480,true)).toBeNull();
 }
});
const features=(x:number,y:number)=>({left:{x:.16*x-.08,y:.11*y-.06},right:{x:.17*x-.09,y:.12*y-.07}});
const targets:BinocularTarget[]=TRAIN.map(([x,y])=>({target:{x,y},features:Array.from({length:16},()=>features(x,y))}));
it('fits two independent affine maps and refuses divergent/missing geometry',()=>{
 const m=fitBinocular(targets,1200,900);
 expect(m.leftWeight).toBeGreaterThanOrEqual(.25);expect(m.leftWeight).toBeLessThanOrEqual(.75);
 const p=estimateBinocular(m,features(.32,.68))!;
 expect(p.fused!.x).toBeCloseTo(.32,1);expect(p.fused!.y).toBeCloseTo(.68,1);
 expect(estimateBinocular(m,null)).toBeNull();
 expect(estimateBinocular(m,{left:features(.15,.16).left,right:features(.85,.85).right})?.fused).toBeNull();
 expect(()=>fitBinocular(targets.map(t=>({...t,features:t.features.map(()=>features(.5,.5))})),1200,900)).toThrow();
});
it('worker sample IDs train only accepted targets, resets and needs both eyes',()=>{
 const exp=new BinocularExperiment();expect(exp.frame(1,features(.5,.5))).toBeUndefined();exp.reset(true);
 let serial=0;
 targets.forEach((t,index)=>{
  const ids=t.features.map(f=>{serial++;exp.frame(serial,f);return serial;});
  // Unaccepted synthetic outlier must not train this target.
  exp.frame(++serial,features(.99,.99));
  exp.train(index,ids,t.target,1200,900);
 });
 expect(exp.frame(++serial,features(.4,.6))?.state).toBe('ready');
 expect(exp.frame(++serial,null)?.estimate).toBeNull();
 exp.reset(true);exp.train(0,Array(9).fill(null),{x:.5,y:.5},1200,900);
 expect(exp.frame(++serial,features(.4,.6))?.state).toBe('insufficient-geometry');
 exp.reset(false);expect(exp.frame(++serial,features(.4,.6))).toBeUndefined();
});
it('paired verification counts absent and offscreen predictions against coverage',()=>{
 const target={x:500,y:400},p={x:.5,y:.5};
 const m=compareMethod([...Array(7).fill(p),null,{x:2,y:.5}],target,1000,800);
 expect(m.count).toBe(9);expect(m.available).toBe(7);expect(m.pass).toBe(false);
 expect(compareMethod(Array(9).fill(p),target,1000,800).pass).toBe(true);
});
