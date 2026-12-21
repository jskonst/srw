import {describe,it,expect} from 'vitest';
import {eyeRatio,EyeOpeningGate,eyeDebugRounded} from './eyeOpening';
const open={left:.16,right:.12,leftBlink:.08,rightBlink:.12};
function learn(g:EyeOpeningGate){g.begin();let r;for(let i=0;i<16;i++)r=g.update(open, i*60);return r!;}
describe('eye opening gate',()=>{
 it('uses pixel aspect ratio, handles tilted eye geometry, rejects missing or tiny eyes',()=>{
  const lm=Array.from({length:478},()=>({x:.5,y:.5}));
  const coords=[[100,100],[110,96],[130,96],[140,100],[130,104],[110,104]];
  [362,385,387,263,373,380].forEach((id,i)=>{lm[id]={x:coords[i][0]/640,y:coords[i][1]/480};});
  expect(eyeRatio(lm,'left',640,480)).toBeCloseTo(.2);
  expect(eyeRatio(lm,'left',640,640)).toBeCloseTo(.2*640/480);
  expect(eyeRatio(lm.slice(0,200),'left',640,480)).toBeNull();
  expect(eyeRatio(lm,'left',64,48)).toBeNull();
 });
 it('requires explicit natural eyes-open setup, learns asymmetric eyes and rejects either closed',()=>{
  const g=new EyeOpeningGate();
  expect(g.update(open,0).status).toBe('waiting');
  const r=learn(g);expect(r.status).toBe('open');expect(r.ready).toBe(true);
  expect(r.leftThreshold).toBeCloseTo(.088);expect(r.rightThreshold).toBeCloseTo(.075);
  expect(g.update({...open,left:.04},1000).status).toBe('closed');
  expect(g.update({...open,rightBlink:.8},1100).status).toBe('closed');
  expect(g.update({...open,right:null},1200).status).toBe('unknown');
  expect(g.update({...open,leftBlink:null},1300).status).toBe('unknown');
  expect(g.update(open,1400).status).toBe('open');
  g.begin();expect(g.update(open,1500).ready).toBe(false);
 });
 it('never learns from blinks, occlusion, implausible geometry or interrupted samples',()=>{
  const g=new EyeOpeningGate();g.begin();
  for(let i=0;i<80;i++)expect(g.update({...open,rightBlink:.9},i*60).ready).toBe(false);
  for(let i=0;i<40;i++)expect(g.update({...open,right:.04},5000+i*60).ready).toBe(false);
  for(let i=0;i<40;i++)expect(g.update(i%2?open:{...open,left:null},8000+i*60).ready).toBe(false);
  for(let i=0;i<40;i++)expect(g.update(open,12000+i*600).ready).toBe(false);
  expect(eyeDebugRounded(learn(g)).leftThreshold).toBe(.088);
  g.clear();expect(g.update(open,2000).status).toBe('waiting');
 });
});
