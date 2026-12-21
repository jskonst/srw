import type {Card} from '../Card/ActionCard';
import {validPoint,type Point,type Hit} from '../gaze/dwell';
export const CARDS: Card[] = [
  {id:'drink',label:'Пить',phrase:'Я хочу пить',icon:'💧'},
  {id:'eat',label:'Есть',phrase:'Я хочу есть',icon:'🍽️'},
  {id:'sleep',label:'Спать',phrase:'Я хочу отдохнуть',icon:'🌙'},
  {id:'toilet',label:'Туалет',phrase:'Мне нужно в туалет',icon:'🚻'},
  {id:'yes',label:'Да',phrase:'Да',icon:'✓'},
  {id:'no',label:'Нет',phrase:'Нет',icon:'✕'},
  {id:'help',label:'Помощь',phrase:'Мне нужна помощь',icon:'✋'},
  {id:'pause',label:'Пауза',phrase:'',icon:'Ⅱ'},
];
export const PRACTICE_CARDS:Card[]=[...Array.from({length:7},(_,i)=>({id:'practice-'+(i+1),label:'Цель '+(i+1),phrase:'',icon:String(i+1)})),CARDS.find(c=>c.id==='pause')!];
export const CONFIRM:Card={id:'confirm',label:'Подтвердить',phrase:'',icon:'✓'};
export const CANCEL:Card={id:'cancel',label:'Отменить',phrase:'',icon:'✕'};
export type Mode = 'manual' | 'mouse' | 'starting' | 'camera-ready' | 'calibrating' | 'camera-paused' | 'gaze' | 'gaze-practice';
export type SelectionMode='confirm'|'direct';
export const isCameraSelection=(m:Mode)=>m==='gaze'||m==='gaze-practice';

export function classify(point:Point|null): Hit {
  if (!validPoint(point,innerWidth,innerHeight)) return null;
  const element = document.elementFromPoint(point.x,point.y);
  if (element?.closest('[data-neutral]')) return 'neutral';
  const button = element?.closest<HTMLElement>('[data-gaze-id]');
  if (!button) return null;
  const box=button.getBoundingClientRect();
  const margin=Math.min(12,box.width*.08,box.height*.08);
  if(point.x<box.left+margin || point.x>box.right-margin || point.y<box.top+margin || point.y>box.bottom-margin) return null;
  return button.dataset.gazeId || null;
}

export function speakLocally(text:string):boolean {
  try {
  if (!('speechSynthesis' in window)) return false;
  const voice = speechSynthesis.getVoices().find(v=>v.localService && v.lang.toLowerCase().startsWith('ru'));
  if (!voice) return false;
  speechSynthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.voice=voice; utterance.lang=voice.lang;
  speechSynthesis.speak(utterance);
  return true;
  }catch{return false;}
}

