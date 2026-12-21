import type {useGazeController} from './useGazeController';
import ActionCard from '../Card/ActionCard';
import {centralPageCards,CENTRAL_PAGES} from './centralLayout';
import {signalText} from '../gaze/diagnostic';
type Props=Pick<ReturnType<typeof useGazeController>,'boardPage'|'practiceActive'|'pending'|'dwell'|'activate'|'request'|'tracking'|'diagnostic'|'practiceCount'|'practiceLast'|'stop'|'pause'|'selectionMode'|'recordStatus'>;
export default function CentralArena({boardPage,practiceActive,pending,dwell,activate,request,tracking,diagnostic,practiceCount,practiceLast,stop,pause,selectionMode,recordStatus}:Props){
 const cards=centralPageCards(boardPage,practiceActive,!!pending);
 return <section className="central-arena" aria-label={practiceActive?'Тренировочные цели':'Карточки общения'}>
  <header className="central-header">
   <div><b className="indicator on">{practiceActive?'Тренировка взгляда':'Взгляд активен'}</b><span>Группа {boardPage+1}/{CENTRAL_PAGES}</span></div>
   <div className="central-controls"><button onClick={()=>pause()}>Настройки / пауза</button><button className="stop" onClick={()=>stop()}>Стоп (Esc)</button></div>
   <small role="status">{tracking?signalText(diagnostic.signal):'Нет свежего сигнала, выбор остановлен'}{recordStatus.active?' · ● Запись':''}</small>
  </header>
  <div className="neutral central-neutral" data-neutral>{dwell.locked?'Посмотрите сюда для нового выбора':'Нейтральная зона · отдых'}</div>
  {cards.map((card,i)=>card&&<div key={i} className={'central-slot slot-'+i}><ActionCard card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>activate(card.id)}/></div>)}
  <section className="central-message" aria-label={practiceActive?'Тренировка без сообщений':'Сообщение'}>
   {practiceActive?<><span>Только тренировка — без сообщений и озвучивания</span><strong>Засчитано целей: <b data-practice-count>{practiceCount}</b>{practiceLast?' · '+practiceLast:''}</strong></>:<><span>{pending?'Подтвердите выбранную фразу':selectionMode==='direct'?'Выбранное сообщение':'Подтверждённое сообщение'}</span><strong aria-live="polite">{pending?.phrase||request||'—'}</strong></>}
   <small>Нейтральная полоса → удержание карточки. «Ещё» меняет группу. Только локальный прототип, не вызов помощи.</small>
  </section>
 </section>;
}
