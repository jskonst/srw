import {describe,it,expect} from 'vitest';
import {Dwell, validPoint} from './dwell';
function unlock(d:Dwell,now=0){d.feed('neutral',now,1000);d.feed('neutral',now+200,1000);d.feed('neutral',now+400,1000);}
describe('dwell safety',()=>{
 it('starts locked and requires valid continuous neutral fixation',()=>{
  const d=new Dwell();
  expect(d.feed('drink',0,1000).locked).toBe(true);
  expect(d.feed(null,1200,1000).locked).toBe(true);
  unlock(d,1400); expect(d.feed('drink',1900,1000).locked).toBe(false);
 });
 it('activates exactly once and only after full continuous hold',()=>{
  const d=new Dwell();unlock(d);
  for(let n=500;n<1500;n+=100)expect(d.feed('drink',n,1000).activation).toBeNull();
  expect(d.feed('drink',1500,1000).activation).toBe('drink');
  for(let n=1600;n<3500;n+=100)expect(d.feed('confirm',n,1000).activation).toBeNull();
  unlock(d,3500); for(let n=4000;n<5000;n+=100)d.feed('confirm',n,1000);
  expect(d.feed('confirm',5000,1000).activation).toBe('confirm');
 });
 it('resets for gap, lost tracking, different card and old timestamp',()=>{
  const d=new Dwell();unlock(d);d.feed('eat',500,1000);d.feed('eat',1000,1000);
  expect(d.feed('eat',1800,1000).progress).toBe(0);
  d.feed('eat',2100,1000);d.feed(null,2200,1000);
  expect(d.feed('eat',2300,1000).progress).toBe(0);
  expect(d.feed('sleep',2400,1000).progress).toBe(0);
  expect(d.feed('sleep',2350,1000).progress).toBe(0);
  expect(d.expire(4000)?.progress).toBe(0);
 });
 it('does not release latch after disappearance and ignores invalid time',()=>{
  const d=new Dwell(); unlock(d);
  for(let n=500;n<=1500;n+=100)d.feed('eat',n,1000);
  d.feed('neutral',1600,1000);d.feed(null,1800,1000);
  expect(d.feed('neutral',2200,1000).locked).toBe(true);
  expect(d.feed('eat',NaN,1000).locked).toBe(true);
 });
 it('rejects invalid or outside-screen predictions',()=>{
  expect(validPoint({x:1,y:1},10,10)).toBe(true);
  for(const p of [null,{x:NaN,y:1},{x:1,y:Infinity},{x:-1,y:1},{x:10,y:1}])expect(validPoint(p,10,10)).toBe(false);
 });
});

it('direct selection is latched across repeated cards and lost signal until valid neutral rearm',()=>{
 const d=new Dwell();unlock(d);
 for(let t=500;t<1500;t+=100)expect(d.feed('drink',t,1000).activation).toBeNull();
 expect(d.feed('drink',1500,1000).activation).toBe('drink');
 for(let t=1600;t<3500;t+=100)expect(d.feed(t%200?'drink':'eat',t,1000).activation).toBeNull();
 expect(d.feed(null,3600,1000).locked).toBe(true);
 expect(d.expire(4300)?.locked).toBe(true);
 for(let t=4400;t<6000;t+=100)expect(d.feed('eat',t,1000).activation).toBeNull();
 unlock(d,6100);
 for(let t=6600;t<7600;t+=100)expect(d.feed('eat',t,1000).activation).toBeNull();
 expect(d.feed('eat',7600,1000).activation).toBe('eat');
});
