import {describe,it,expect} from 'vitest';
import {centralPageCards,centralViewport,CENTRAL_PAGES} from './centralLayout';
describe('central board',()=>{
 it('exposes every phrase and pause in four accessible groups',()=>{
  const ids=Array.from({length:CENTRAL_PAGES},(_,page)=>{
   const cards=centralPageCards(page,false,false);
   expect(cards).toHaveLength(4);expect(cards[2]?.id).toBe('more');expect(cards[3]?.id).toBe('pause');
   return cards.slice(0,2).map(c=>c?.id).filter(Boolean);
  }).flat();
  expect(ids.sort()).toEqual(['drink','eat','help','no','sleep','toilet','yes']);
 });
 it('keeps practice isolated and confirmation distinct',()=>{
  for(let i=0;i<CENTRAL_PAGES;i++)expect(centralPageCards(i,true,true).every(c=>!c||!c.phrase)).toBe(true);
  expect(centralPageCards(0,false,true).map(c=>c?.id)).toEqual(['cancel','confirm',undefined,'pause']);
  expect(centralViewport(320,480)).toBe(true);expect(centralViewport(320,479)).toBe(false);
 });
});
