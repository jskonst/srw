import type {Card} from '../Card/ActionCard';
import {CARDS,PRACTICE_CARDS,CONFIRM,CANCEL} from './selection';

export type BoardLayout='central'|'classic';
const pause=CARDS.find(c=>c.id==='pause')!;
const groups=[['drink','eat'],['sleep','toilet'],['yes','no'],['help']];
const practiceGroups=[['practice-1','practice-2'],['practice-3','practice-4'],['practice-5','practice-6'],['practice-7']];
export const CENTRAL_PAGES=groups.length;
export function centralPageCards(page:number,practice:boolean,pending:boolean):readonly (Card|null)[]{
 if(pending&&!practice)return [CANCEL,CONFIRM,null,pause];
 const source=practice?PRACTICE_CARDS:CARDS;
 const ids=(practice?practiceGroups:groups)[page]??groups[0];
 const more:Card={id:'more',label:page===CENTRAL_PAGES-1?'В начало':'Ещё',phrase:'',icon:'↻'};
 return [source.find(c=>c.id===ids[0])??null,source.find(c=>c.id===ids[1])??null,more,pause];
}
export function centralViewport(width:number,height:number){return width>=300&&height>=480;}
