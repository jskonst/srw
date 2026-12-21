import ActionCard from '../Card/ActionCard';
import {CARDS,PRACTICE_CARDS,CONFIRM,CANCEL,speakLocally} from './selection';
import type {useGazeController} from './useGazeController';
export default function CommunicationBoard({gazeActive,dwell,practiceActive,practiceCount,practiceLast,pause,pending,activate,selectionMode,request,setVoiceMessage,setRequest,autoVoiceRef,setAutoVoice,autoVoice,voiceMessage}:Pick<ReturnType<typeof useGazeController>,'gazeActive'|'dwell'|'practiceActive'|'practiceCount'|'practiceLast'|'pause'|'pending'|'activate'|'selectionMode'|'request'|'setVoiceMessage'|'setRequest'|'autoVoiceRef'|'setAutoVoice'|'autoVoice'|'voiceMessage'>){return <>
    <div className="neutral" data-neutral>{gazeActive&&dwell.locked?'Посмотрите сюда, чтобы разблокировать выбор':'Нейтральная зона · отдых'}</div>
    {practiceActive?<><section className="practice-banner" aria-label="Тренировка без сообщений"><strong>Только тренировка взгляда — сообщения и озвучивание отключены</strong><span>Засчитано целей: <b data-practice-count>{practiceCount}</b>{practiceLast?' · последняя: '+practiceLast:''}</span><small>Смотрите на нейтральную полосу, затем на цель. Здесь нет карточек реальных потребностей.</small></section>
      <section className="board practice-board" aria-label="Тренировочные цели">{PRACTICE_CARDS.map(card=><ActionCard key={card.id} card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>{if(card.id==='pause')pause();}}/>)}</section></>
      :pending ? <section className="confirmation" aria-label="Подтверждение">
      <h2>{pending.phrase}</h2><p>Это сообщение ещё не подтверждено.</p>
      <div className="confirm-row">{[CANCEL,CONFIRM].map(card=><ActionCard key={card.id} card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>activate(card.id)}/>)}</div>
    </section>:<section className="board" aria-label="Карточки общения">{CARDS.map(card=><ActionCard key={card.id} card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>activate(card.id)}/>)}</section>}
    {!practiceActive&&<section className="output" aria-label="Сообщение"><span>{selectionMode==='direct'?'Выбранное сообщение':'Подтверждённое сообщение'}</span><strong aria-live="polite">{request||'—'}</strong>
      <div className="output-actions">
        <button disabled={!request} onClick={()=>{setVoiceMessage(speakLocally(request)?'':'Нет локального русского голоса.');}}>Озвучить</button>
        <button disabled={!request} onClick={()=>{setRequest('');setVoiceMessage('');}}>Очистить</button>
        <label><input type="checkbox" checked={autoVoice} onChange={e=>{autoVoiceRef.current=e.target.checked;setAutoVoice(e.target.checked);}}/> Озвучивать выбранную фразу локально</label>
      </div>
      {voiceMessage&&<p role="status">{voiceMessage}</p>}
    </section>}
</>;}
