import {describe,it,expect} from 'vitest';
import {SessionOwner} from './sessionOwner';
import {inputSample} from './sample';
describe('session ownership',()=>{
 it('ignores late old callbacks and detaches even if stop throws',()=>{
  const owner=new SessionOwner<{stop():void}>();
  const first={stop(){expect(owner.owns(first)).toBe(false);throw Error('partial start');}};
  const next={stop(){}};
  expect(owner.attach(first)).toBe(true);expect(owner.attach(next)).toBe(false);
  owner.stop();expect(owner.session).toBeNull();expect(owner.attach(next)).toBe(true);
  expect(owner.owns(first)).toBe(false);expect(owner.owns(next)).toBe(true);
 });
 it('rejects invalid coordinates even from a contradictory adapter',()=>{
  for(const signal of ['stale','eyes-closed','eyes-unknown','no-face','processing-error','out-of-screen','waiting'] as const)
   expect(inputSample({x:4,y:3},signal).point).toBeNull();
  expect(inputSample({x:4,y:3},'estimate',651).point).toBeNull();
  expect(inputSample({x:NaN,y:3},'estimate').point).toBeNull();
  expect(inputSample({x:-10,y:3},'estimate',650).kind).toBe('estimate'); // raw train/offscreen visual only; viewport gate separate
 });
});
