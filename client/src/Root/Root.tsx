import { useEffect, useRef, useState } from 'react';
import ActionCard, { type Card } from '../Card/ActionCard';
import { CameraSession } from '../Camera/Camera';
import { WebEyeTrackSession } from '../Camera/WebEyeTrackSession';
import CameraPreview from '../Camera/CameraPreview';
import type { EngineId,GazeSession,Signal } from '../Camera/session';
import { Dwell, type DwellResult, type Hit, type Point, validPoint } from '../gaze/dwell';
import { SignalMonitor,initialSignal,signalText } from '../gaze/diagnostic';
import { Calibration, TARGETS, TRAIN, TARGET_TIMEOUT,REQUIRED_SAMPLES,SAMPLE_SPAN_MS } from '../gaze/calibration';

const CARDS: Card[] = [
  {id:'drink',label:'Пить',phrase:'Я хочу пить',icon:'💧'},
  {id:'eat',label:'Есть',phrase:'Я хочу есть',icon:'🍽️'},
  {id:'sleep',label:'Спать',phrase:'Я хочу отдохнуть',icon:'🌙'},
  {id:'toilet',label:'Туалет',phrase:'Мне нужно в туалет',icon:'🚻'},
  {id:'yes',label:'Да',phrase:'Да',icon:'✓'},
  {id:'no',label:'Нет',phrase:'Нет',icon:'✕'},
  {id:'help',label:'Помощь',phrase:'Мне нужна помощь',icon:'✋'},
  {id:'pause',label:'Пауза',phrase:'',icon:'Ⅱ'},
];
const CONFIRM:Card={id:'confirm',label:'Подтвердить',phrase:'',icon:'✓'};
const CANCEL:Card={id:'cancel',label:'Отменить',phrase:'',icon:'✕'};
type Mode = 'manual' | 'mouse' | 'starting' | 'camera-ready' | 'calibrating' | 'camera-paused' | 'gaze';

function classify(point:Point|null): Hit {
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

function speakLocally(text:string):boolean {
  if (!('speechSynthesis' in window)) return false;
  const voice = speechSynthesis.getVoices().find(v=>v.localService && v.lang.toLowerCase().startsWith('ru'));
  if (!voice) return false;
  speechSynthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.voice=voice; utterance.lang=voice.lang;
  speechSynthesis.speak(utterance);
  return true;
}

export default function Root() {
  const [mode,setMode]=useState<Mode>('manual');
  const modeRef=useRef<Mode>('manual');
  const [message,setMessage]=useState('Камера выключена. Доступны мышь, касание и клавиатура.');
  const [pending,setPending]=useState<Card|null>(null);
  const pendingRef=useRef<Card|null>(null);
  const [request,setRequest]=useState('');
  const [hold,setHold]=useState(1500);
  const holdRef=useRef(1500);
  const [dwell,setDwell]=useState<DwellResult>({target:null,progress:0,activation:null,locked:true});
  const engine=useRef(new Dwell());
  const camera=useRef<GazeSession|null>(null);
  const [trackerId,setTrackerId]=useState<EngineId>('webgazer');
  const trackerRef=useRef<EngineId>('webgazer');
  const [accuracy,setAccuracy]=useState('');
  const [starting,setStarting]=useState(false);
  const calibration=useRef<Calibration|null>(null);
  const [step,setStep]=useState(0);
  const [calibrated,setCalibrated]=useState(false);
  const calibratedRef=useRef(false);
  const [tracking,setTracking]=useState(false);
  const monitor=useRef(new SignalMonitor());
  const [diagnostic,setDiagnostic]=useState(initialSignal);
  const lastDiagnosticUpdate=useRef(0);
  const [showPreview,setShowPreview]=useState(false);
  const [calProgress,setCalProgress]=useState({samples:0,recorded:0,limit:0,remaining:Math.ceil(TARGET_TIMEOUT/1000),continuous:0});
  const updateCalProgress=(now:number)=>{
    const c=calibration.current;
    if(c){c.expire(now);setCalProgress({samples:c.samples.length,recorded:c.recorded,limit:c.recordLimit??0,
      remaining:Math.max(0,Math.ceil((TARGET_TIMEOUT-(now-c.started))/1000)),
      continuous:c.firstValid===null?0:Math.min(SAMPLE_SPAN_MS,Math.max(0,now-c.firstValid))});}
  };
  const lastValid=useRef(0);
  const mousePoint=useRef<Point|null>(null);
  const [cursor,setCursor]=useState<Point|null>(null);
  const [voiceMessage,setVoiceMessage]=useState('');
  const [autoVoice,setAutoVoice]=useState(false);
  const autoVoiceRef=useRef(false);

  const updateMode=(next:Mode)=>{modeRef.current=next;setMode(next);};
  const setChoice=(next:Card|null)=>{pendingRef.current=next;setPending(next);};
  const invalidate=()=>{calibratedRef.current=false;setCalibrated(false);setAccuracy('');};
  const resetDwell=()=>{setDwell(engine.current.reset());setCursor(null);};
  const stop=(reason='Камера выключена. Выбор возможен вручную.')=>{
    camera.current?.stop(); camera.current=null; calibration.current=null;
    invalidate(); resetDwell();setChoice(null);setTracking(false);lastValid.current=0;
    monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setShowPreview(false);
    mousePoint.current=null;updateMode('manual');setMessage(reason);
  };
  const pause=(reason='Управление взглядом на паузе. Для продолжения нажмите кнопку вручную.')=>{
    const current=modeRef.current;
    resetDwell();setChoice(null);calibration.current=null;
    if(current==='mouse'){mousePoint.current=null;updateMode('manual');}
    else if(camera.current){updateMode('camera-paused');}
    else updateMode('manual');
    setMessage(reason);
  };
  const activate=(id:string)=>{
    if (id==='pause'){pause();return;}
    if(pendingRef.current){
      if(id==='confirm'){
        const phrase=pendingRef.current.phrase;
        setRequest(phrase);setVoiceMessage('');
        if(autoVoiceRef.current && !speakLocally(phrase))setVoiceMessage('Локальный русский голос недоступен. Сообщение остаётся на экране.');
        setChoice(null); resetDwell();setMessage('Сообщение подтверждено и показано на экране.');
      }else if(id==='cancel'){setChoice(null);resetDwell();setMessage('Выбор отменён.');}
      return;
    }
    const card=CARDS.find(c=>c.id===id);
    if(card){setChoice(card);resetDwell();setMessage('Проверьте выбранное сообщение. Подтвердите или отмените.');}
  };
  const activateRef=useRef(activate);activateRef.current=activate;
  function feed(point:Point|null) {
    const current=modeRef.current;
    if(current!=='gaze' && current!=='mouse')return;
    if(document.hidden){stop('Вкладка скрыта — камера выключена.');return;}
    const valid=validPoint(point,innerWidth,innerHeight);
    setCursor(valid?point:null);
    const result=engine.current.feed(classify(point),performance.now(),holdRef.current);
    setDwell(result);
    if(result.activation)activateRef.current(result.activation);
  }
  const receive=(point:Point|null,signal:Signal=point?'estimate':'no-estimate')=>{
    const now=performance.now();
    const valid=validPoint(point,innerWidth,innerHeight);
    if(valid){lastValid.current=now;setTracking(true);}
    else setTracking(false);
    monitor.current.add(now,valid?'estimate':point?'out-of-screen':signal,valid);
    // Always show a real current estimate in setup/calibration, explicitly
    // uncalibrated. Never invent or clamp a point when no estimate exists.
    if(modeRef.current!=='gaze'&&modeRef.current!=='mouse')setCursor(valid?point:null);
    if(modeRef.current==='calibrating' && calibration.current){
      const c=calibration.current;
      const session=camera.current;
      const sample=session?.rawTraining&&c.index<TRAIN.length?point:(valid?point:null);
      const result=c.step(now,sample,innerWidth,innerHeight,p=>session?.record(p),
        (target,samples,index)=>session?.completeTarget?.(target,samples,index,innerWidth,innerHeight));
      updateCalProgress(now);
      if(result==='next')setStep(c.index);
      if(result==='passed'||result==='failed'){
        calibration.current=null;
        if(result==='passed'){
          calibratedRef.current=true;setCalibrated(true);
          updateMode('camera-paused');setAccuracy(c.summary());setMessage('Проверка 4 точек пройдена. Для начала выбора включите управление взглядом.');
        }else{
          invalidate();setAccuracy(c.summary());updateMode('camera-paused');
          const detail=c.index>=TARGETS.length?'Проверка четырёх точек не пройдена: ошибка слишком велика.':
            'Точка '+(c.index+1)+'/13: '+c.samples.length+'/'+REQUIRED_SAMPLES+' измерений'+
            (c.recordLimit!==undefined&&c.index<TRAIN.length?' · образцы '+c.recorded+'/'+c.recordLimit:'')+'. '+signalText(monitor.current.snapshot(now).signal);
          setMessage(c.failure||('Калибровка не пройдена. '+detail+' Поправьте свет и положение камеры; повторите.'));
        }
      }
    }else if(modeRef.current==='gaze')feed(valid?point:null);
  };
  const receiveRef=useRef(receive);receiveRef.current=receive;

  async function startCamera(){
    if(starting||camera.current)return;
    const session:GazeSession=trackerRef.current==='webeyetrack'?new WebEyeTrackSession():new CameraSession();camera.current=session;setStarting(true);updateMode('starting');
    resetDwell();invalidate();setChoice(null);monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setMessage('Загрузка локальной модели и запрос камеры. Микрофон не запрашивается.');
    try{
      const ok=await session.start((p,signal)=>{if(camera.current===session)receiveRef.current(p,signal);},message=>{if(camera.current===session)stop(message);});
      if(ok&&camera.current===session){updateMode('camera-ready');setMessage('Камера включена. Откройте предпросмотр, разместите лицо по центру кадра и начните калибровку.');}
    }catch(error){
      if(camera.current===session)stop(error instanceof Error?'Камера недоступна: '+error.message:'Камера недоступна.');
    }finally{setStarting(false);}
  }
  async function startCalibration(){
    const session=camera.current;
    if(!session||!['camera-ready','camera-paused','gaze','calibrating'].includes(modeRef.current))return;
    invalidate();resetDwell();setChoice(null);updateMode('calibrating');
    calibration.current=null;setStep(0);setCalProgress({samples:0,recorded:0,limit:session.calibrationRecordLimit??0,remaining:Math.ceil(TARGET_TIMEOUT/1000),continuous:0});setMessage('Смотрите на выделенную точку. Переходы автоматические, нажимать не нужно.');
    try{
      await session.clear();
      if(camera.current===session&&modeRef.current==='calibrating')calibration.current=new Calibration(performance.now(),!!session.rawTraining,session.calibrationRecordLimit);
    }catch{if(camera.current===session)pause('Не удалось очистить калибровку. Повторите попытку.');}
  }
  function enableGaze(){
    if(!camera.current||!calibratedRef.current||!['camera-paused','camera-ready'].includes(modeRef.current))return;
    resetDwell();setChoice(null);updateMode('gaze');setMessage('Смотрите сначала на нейтральную полосу, затем на карточку.');
  }
  function togglePreview(next:boolean){
    if(modeRef.current==='gaze')pause('Предпросмотр изменён. Выбор на паузе; для продолжения включите взгляд вручную.');
    setShowPreview(next);
  }
  function switchTracker(next:EngineId){
    if(next===trackerRef.current)return;
    stop('Движок изменён. Камера и старая калибровка сброшены; включите камеру и пройдите проверку заново.');
    trackerRef.current=next;setTrackerId(next);
  }
  function mouseMode(){
    stop('Режим тренировки. Камера не используется.');
    updateMode('mouse');setMessage('Тренировка мышью: наведите курсор на нейтральную полосу, затем удерживайте над карточкой.');
  }

  useEffect(()=>{
    const interval=window.setInterval(()=>{
      const now=performance.now();
      if(modeRef.current==='mouse')feed(mousePoint.current);
      else if(modeRef.current==='gaze'){
        const expired=engine.current.expire(now);
        if(expired){setDwell(expired);setCursor(null);}
      }
      if(modeRef.current!=='mouse'&&modeRef.current!=='manual'&&now-lastValid.current>650){setTracking(false);setCursor(null);}
      if(now-lastDiagnosticUpdate.current>=200){
        lastDiagnosticUpdate.current=now;
        if(camera.current){setDiagnostic(monitor.current.snapshot(now));updateCalProgress(now);}
      }
      if(modeRef.current==='calibrating'&&calibration.current&&now-calibration.current.started>TARGET_TIMEOUT){
        const c=calibration.current;const snap=monitor.current.snapshot(now);
        invalidate();pause('Калибровка остановлена: точка '+(c.index+1)+'/13, '+c.samples.length+'/'+REQUIRED_SAMPLES+' измерений'+(c.recordLimit!==undefined&&c.index<TRAIN.length?' · образцы '+c.recorded+'/'+c.recordLimit:'')+'. '+signalText(snap.signal)+' Проверьте кадр и повторите калибровку.');
      }
    },80);
    const move=(e:PointerEvent)=>{if(modeRef.current==='mouse')mousePoint.current={x:e.clientX,y:e.clientY};};
    const leave=()=>{mousePoint.current=null;};
    const hidden=()=>{if(document.hidden)stop('Вкладка скрыта — камера выключена.');};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();stop('Остановлено клавишей Escape.');}};
    const resize=()=>{if(camera.current){invalidate();pause('Размер окна изменился. Нужна повторная калибровка.');}else resetDwell();};
    const blur=()=>{if(['mouse','gaze','calibrating'].includes(modeRef.current))pause('Окно потеряло фокус. Выбор приостановлен.');};
    window.addEventListener('pointermove',move);document.documentElement.addEventListener('pointerleave',leave);
    window.addEventListener('keydown',key);window.addEventListener('resize',resize);window.addEventListener('blur',blur);
    document.addEventListener('visibilitychange',hidden);
    return ()=>{clearInterval(interval);camera.current?.stop();window.removeEventListener('pointermove',move);
      document.documentElement.removeEventListener('pointerleave',leave);window.removeEventListener('keydown',key);
      window.removeEventListener('resize',resize);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',hidden);};
  // Callbacks read refs, so the timer/listeners deliberately install once.
  },[]);

  const gazeActive=mode==='gaze'||mode==='mouse';
  const cameraOn=mode!=='manual'&&mode!=='mouse';
  return <main className="shell">
    <div inert={mode==='calibrating'}>
    <header className="header"><div><p className="eyebrow">SRW · ВЗГЛЯД</p><h1>Доска общения</h1></div>
      <span className={'indicator '+(gazeActive?'on':'')}>{mode==='mouse'?'Тренировка':mode==='gaze'?'Взгляд активен':cameraOn?'Камера / настройка':'Ручной режим'}</span>
    </header>
    <div className="toolbar" aria-label="Управление">
      <label className="hold">Движок <select aria-label="Движок взгляда" value={trackerId} onChange={e=>switchTracker(e.target.value as EngineId)}>
        <option value="webgazer">WebGazer (базовый)</option><option value="webeyetrack">WebEyeTrack (эксперимент)</option>
      </select></label>
      {!cameraOn && <button onClick={startCamera} disabled={starting}>Включить камеру</button>}
      {cameraOn && mode!=='starting' && <button onClick={startCalibration} disabled={mode==='calibrating'}>Калибровка</button>}
      {cameraOn&&<button aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>}
      {cameraOn && calibrated && mode!=='gaze' && mode!=='calibrating' && <button className="primary" onClick={enableGaze}>Включить взгляд</button>}
      {gazeActive && <button onClick={()=>pause()}>Пауза</button>}
      <button onClick={mouseMode} disabled={cameraOn||mode==='mouse'||starting}>Тренировка мышью</button>
      {cameraOn && <button className="stop" onClick={()=>stop()}>Выключить камеру (Esc)</button>}
      {mode==='mouse' && <button onClick={()=>stop()}>Выйти из тренировки (Esc)</button>}
      <label className="hold">Удержание <select aria-label="Время удержания" value={hold} onChange={e=>{const value=Number(e.target.value);holdRef.current=value;setHold(value);resetDwell();}}>
        <option value={1000}>1 с</option><option value={1500}>1,5 с</option><option value={2000}>2 с</option><option value={3000}>3 с</option>
      </select></label>
    </div>
    <p className="status" role="status">{message}{mode==='gaze'&&!tracking?' · Нет сигнала, выбор остановлен.':''}</p>
    {cameraOn&&<div className="signal-status" data-signal={diagnostic.signal}><strong>{signalText(diagnostic.signal)}</strong><span>Измерения: {diagnostic.fps}/с · в экране {diagnostic.valid}/{diagnostic.total} · {calibrated?'калибровано':'сырая оценка, выбор отключён'}</span></div>}
    {accuracy&&<p className="accuracy" role="status">{trackerId==='webgazer'?'WebGazer':'WebEyeTrack'}: {accuracy}</p>}
    <div className="neutral" data-neutral>{gazeActive&&dwell.locked?'Посмотрите сюда, чтобы разблокировать выбор':'Нейтральная зона · отдых'}</div>
    {pending ? <section className="confirmation" aria-label="Подтверждение">
      <h2>{pending.phrase}</h2><p>Это сообщение ещё не подтверждено.</p>
      <div className="confirm-row">{[CANCEL,CONFIRM].map(card=><ActionCard key={card.id} card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>activate(card.id)}/>)}</div>
    </section>:<section className="board" aria-label="Карточки общения">{CARDS.map(card=><ActionCard key={card.id} card={card} active={dwell.target===card.id} progress={dwell.target===card.id?dwell.progress:0} onClick={()=>activate(card.id)}/>)}</section>}
    <section className="output" aria-label="Сообщение"><span>Подтверждённое сообщение</span><strong aria-live="polite">{request||'—'}</strong>
      <div className="output-actions">
        <button disabled={!request} onClick={()=>{setVoiceMessage(speakLocally(request)?'':'Нет локального русского голоса.');}}>Озвучить</button>
        <button disabled={!request} onClick={()=>{setRequest('');setVoiceMessage('');}}>Очистить</button>
        <label><input type="checkbox" checked={autoVoice} onChange={e=>{autoVoiceRef.current=e.target.checked;setAutoVoice(e.target.checked);}}/> Озвучивать подтверждение локально</label>
      </div>
      {voiceMessage&&<p role="status">{voiceMessage}</p>}
    </section>
    <footer>Исследовательский прототип. Не является медицинским устройством, вызовом помощи или единственным способом общения. Сообщения остаются на этом экране. Кадры и калибровка не отправляются на сервер. <a href="./licenses/index.html">Исходники и лицензии</a>.</footer>
    </div>
    {cameraOn&&showPreview&&mode!=='calibrating'&&<CameraPreview session={camera.current} onHide={()=>togglePreview(false)}/>}
    {mode==='calibrating'&&<div className={'calibration '+(showPreview?(TARGETS[step][0]>.65?'preview-left':'preview-right'):'')} role="dialog" aria-modal="true" aria-label="Калибровка взгляда">
      <div className="calibration-actions">
       <button className="calibration-action" aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>
       <button className="calibration-action" onClick={startCalibration}>Начать заново</button>
       <button autoFocus className="stop calibration-stop" onClick={()=>stop('Калибровка отменена. Камера выключена.')}>Стоп (Esc)</button>
      </div>
      <div className="calibration-caption"><strong>{step<TRAIN.length?'Калибровка':'Проверка точности'} · {step+1}/{TARGETS.length}</strong><br/>Смотрите на жёлтую точку. Голубое кольцо — оценка взгляда, не кнопка.</div>
      <div className="calibration-debug" data-signal={diagnostic.signal}>
        <strong>{signalText(diagnostic.signal)}</strong>
        <span>{Math.min(calProgress.samples,REQUIRED_SAMPLES)}/{REQUIRED_SAMPLES} измерений · {Math.round(calProgress.continuous)} / {SAMPLE_SPAN_MS} мс · осталось {calProgress.remaining} с</span>
        {step<TRAIN.length&&calProgress.limit>0&&<span>Образцы WebGazer: {calProgress.recorded}/{calProgress.limit}</span>}
        <progress value={Math.min(calProgress.samples,REQUIRED_SAMPLES)} max={REQUIRED_SAMPLES} aria-label="Прогресс измерений"/>
      </div>
      <span className="calibration-target" style={{left:TARGETS[step][0]*100+'%',top:TARGETS[step][1]*100+'%'}}/>
      {showPreview&&<CameraPreview session={camera.current} side={TARGETS[step][0]>.65?'left':'right'} onHide={()=>togglePreview(false)}/>}
    </div>}
    {cursor&&(gazeActive||cameraOn)&&<span className={'cursor '+(cameraOn&&mode!=='gaze'?'raw-cursor':'')} style={{left:cursor.x,top:cursor.y}} aria-hidden="true"/>}
  </main>;
}
