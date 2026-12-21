import type {ResearchFrame,ResearchComparison,ResearchState} from '../gaze/binocular';
import {visualEstimate,visualExpired,visualAge,visualDirection,type VisualEstimate} from '../gaze/visualEstimate';
import type {EyeDebug} from '../gaze/eyeOpening';
import type {FrameTiming,ModelProvider} from '../Camera/session';
import { useEffect, useRef, useState } from 'react';
import ActionCard, { type Card } from '../Card/ActionCard';
import { CameraSession } from '../Camera/Camera';
import { WebEyeTrackSession } from '../Camera/WebEyeTrackSession';
import CameraPreview from '../Camera/CameraPreview';
import {EngineError,phaseText,type EngineId,type GazeSession,type Signal,type EnginePhase,type ErrorCode} from '../Camera/session';
import {GazeSmoother,type SmoothProfile} from '../gaze/smoothing';
import {GazeRecorder,browserCapabilities,normalized,type DiagnosticEvent,type RecordingStatus} from '../gaze/recorder';
import { Dwell,guardedHit, type DwellResult, type Hit, type Point, validPoint } from '../gaze/dwell';
import { SignalMonitor,initialSignal,signalText } from '../gaze/diagnostic';
import { Calibration, TARGETS, TRAIN, TARGET_TIMEOUT,CALIBRATION_PROFILES,type CalibrationProfile,type TargetQuality } from '../gaze/calibration';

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
const PRACTICE_CARDS:Card[]=[...Array.from({length:7},(_,i)=>({id:'practice-'+(i+1),label:'Цель '+(i+1),phrase:'',icon:String(i+1)})),CARDS.find(c=>c.id==='pause')!];
const CONFIRM:Card={id:'confirm',label:'Подтвердить',phrase:'',icon:'✓'};
const CANCEL:Card={id:'cancel',label:'Отменить',phrase:'',icon:'✕'};
type Mode = 'manual' | 'mouse' | 'starting' | 'camera-ready' | 'calibrating' | 'camera-paused' | 'gaze' | 'gaze-practice';
type SelectionMode='confirm'|'direct';
const isCameraSelection=(m:Mode)=>m==='gaze'||m==='gaze-practice';
type Payload<T=DiagnosticEvent> = T extends DiagnosticEvent ? Omit<T,'engine'|'mode'> : never;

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

const researchText:Record<ResearchState,string>={
 collecting:'Сбор девяти обучающих точек',
 ready:'Две карты настроены; объединение при согласии оценок',
 'insufficient-geometry':'Недостаточно видимых ориентиров обоих глаз для эксперимента',
 'unstable-fit':'Не удалось надёжно настроить обе карты'
};
function ResearchReport({metrics}:{metrics:ResearchComparison[]}){
 const methods=[['baseline','Базовая CNN'],['left','Левый глаз'],['right','Правый глаз'],['fused','Объединение']] as const;
 return <section className="research-report" aria-label="Сравнение методов взгляда">
 <strong>Эксперимент · {metrics.length}/4 независимых точек</strong>
 <p>Одинаковые принятые базовой моделью кадры; пропуски и выходы за экран считаются ошибками. Не управляет карточками.</p>
 {methods.map(([key,label])=>{
  const rows=metrics.map(m=>m[key]),count=rows.reduce((s,m)=>s+m.count,0),available=rows.reduce((s,m)=>s+m.available,0);
  return <div key={key} data-method={key}><b>{label}:</b> {rows.filter(m=>m.pass).length}/{metrics.length} точек · доступно {available}/{count} · ошибки точек {rows.map(m=>m.medianPx===null?'—':Math.round(m.medianPx)+' px').join(' / ')} · в допуске {rows.map(m=>Math.round(m.within18Pct)+'%').join(' / ')}</div>;
 })}
 <small>Показатель каждой точки — медианная ошибка; пороги те же, что у базовой проверки. Экспериментальная оценка не используется для выбора.</small>
 </section>;
}

export default function Root() {
  const [mode,setMode]=useState<Mode>('manual');
  const modeRef=useRef<Mode>('manual');
  const [message,setMessage]=useState('Камера выключена. Доступны мышь, касание и клавиатура.');
  const [pending,setPending]=useState<Card|null>(null);
  const pendingRef=useRef<Card|null>(null);
  const [request,setRequest]=useState('');
  const [selectionMode,setSelectionMode]=useState<SelectionMode>('confirm');
  const selectionModeRef=useRef<SelectionMode>('confirm');
  const [practiceEligible,setPracticeEligible]=useState(false);
  const practiceEligibleRef=useRef(false);
  const [practiceCount,setPracticeCount]=useState(0);
  const [practiceLast,setPracticeLast]=useState('');
  const [hold,setHold]=useState(1500);
  const holdRef=useRef(1500);
  const [dwell,setDwell]=useState<DwellResult>({target:null,progress:0,activation:null,locked:true});
  const engine=useRef(new Dwell());
  const camera=useRef<GazeSession|null>(null);
  const [trackerId,setTrackerId]=useState<EngineId>('webgazer');
  const trackerRef=useRef<EngineId>('webgazer');
  const [accuracy,setAccuracy]=useState('');
  const [experiment,setExperiment]=useState(false);
  const experimentRef=useRef(false);
  const [showResearch,setShowResearch]=useState(false);
  const [researchFrame,setResearchFrame]=useState<ResearchFrame|null>(null);
  const [researchState,setResearchState]=useState<ResearchState>('collecting');
  const [researchMetrics,setResearchMetrics]=useState<ResearchComparison[]>([]);
  const lastResearch=useRef(0);
  const [calProfile,setCalProfile]=useState<CalibrationProfile>('quick');
  const calProfileRef=useRef<CalibrationProfile>('quick');
  const smoother=useRef(new GazeSmoother());
  const [smoothProfile,setSmoothProfile]=useState<SmoothProfile>('balanced');
  const smoothRef=useRef<SmoothProfile>('balanced');
  const [showRaw,setShowRaw]=useState(false);
  const rawRef=useRef(false);
  const recorder=useRef(new GazeRecorder());
  const [recordStatus,setRecordStatus]=useState<RecordingStatus>({active:false,count:0,elapsedMs:0,reason:null});
  const lastSample=useRef<number|null>(null);
  const phaseRef=useRef<EnginePhase>('idle');
  const phaseSince=useRef(0);
  const [startupPhase,setStartupPhase]=useState<EnginePhase>('idle');
  const [phaseElapsed,setPhaseElapsed]=useState(0);
  const [phaseError,setPhaseError]=useState<ErrorCode|null>(null);
  const log=(event:Payload,now=performance.now())=>recorder.current.add(now,{engine:trackerRef.current,mode:modeRef.current,...event} as DiagnosticEvent);
  const recordSettings=()=>log({kind:'settings',smoothing:smoothRef.current,showRaw:rawRef.current,calibrationProfile:calProfileRef.current,binocularExperiment:experimentRef.current,selectionMode:selectionModeRef.current,width:innerWidth,height:innerHeight});
  const logTarget=(c:Calibration)=>{
    if(c.index>=TARGETS.length)return;
    const [x,y]=TARGETS[c.index];
    log({kind:'target',index:c.index+1,target:{x,y},recorded:c.recorded,samples:c.samples.length});
  };
  const setPhase=(next:EnginePhase,errorCode?:ErrorCode)=>{
    phaseRef.current=next;phaseSince.current=performance.now();setStartupPhase(next);setPhaseElapsed(0);setPhaseError(errorCode??null);
    log({kind:'state',phase:next,...(errorCode?{errorCode}:{})});
  };
  const beginRecording=()=>{
    if(!recorder.current.start(performance.now(),browserCapabilities()))return;
    setRecordStatus(recorder.current.status(performance.now()));log({kind:'state',phase:phaseRef.current});recordSettings();
    if(providerRef.current)log({kind:'provider',provider:providerRef.current});
    if(calibration.current)logTarget(calibration.current);
  };
  const endRecording=(reason:'manual'|'hidden'='manual')=>{recorder.current.stop(performance.now(),reason);setRecordStatus(recorder.current.status(performance.now()));};
  const clearRecording=()=>{recorder.current.clear();setRecordStatus(recorder.current.status(performance.now()));};
  const downloadRecording=()=>{
    const serialized=recorder.current.serialize(performance.now());if(!serialized)return;
    const url=URL.createObjectURL(new Blob([serialized],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='srw-gaze-diagnostic.json';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const [starting,setStarting]=useState(false);
  const calibration=useRef<Calibration|null>(null);
  const [step,setStep]=useState(0);
  const [calibrated,setCalibrated]=useState(false);
  const calibratedRef=useRef(false);
  const [tracking,setTracking]=useState(false);
  const monitor=useRef(new SignalMonitor());
  const [eyes,setEyes]=useState<EyeDebug|null>(null);
  const eyeReady=useRef(false);
  const eyesRef=useRef<EyeDebug|null>(null);
  const frameStats=useRef<{timing?:FrameTiming;latency?:number}|null>(null);
  const [frameStatsView,setFrameStatsView]=useState<typeof frameStats.current>(null);
  const [eyeSetup,setEyeSetup]=useState(false);
  const setupSince=useRef(0);
  const [diagnostic,setDiagnostic]=useState(initialSignal);
  const lastDiagnosticUpdate=useRef(0);
  const [showPreview,setShowPreview]=useState(false);
  const [calProgress,setCalProgress]=useState<{samples:number;recorded:number;limit:number;remaining:number;continuous:number;settling:number;quality:TargetQuality|null}>({samples:0,recorded:0,limit:0,remaining:Math.ceil(TARGET_TIMEOUT/1000),continuous:0,settling:0,quality:null});
  const updateCalProgress=(now:number)=>{
    const c=calibration.current;
    if(c){c.expire(now);setCalProgress({samples:c.samples.length,recorded:c.recorded,limit:c.recordLimit??0,
      remaining:Math.max(0,Math.ceil((TARGET_TIMEOUT-(now-c.started))/1000)),
      continuous:c.firstValid===null?0:Math.min(c.config.spanMs,Math.max(0,now-c.firstValid)),settling:Math.max(0,c.config.settleMs-(now-c.started)),quality:c.quality});}
  };
  const lastValid=useRef(0);
  const mousePoint=useRef<Point|null>(null);
  const [cursor,setCursor]=useState<Point|null>(null);
  const diagnosticCursor=useRef<VisualEstimate|null>(null);
  const [diagnosticView,setDiagnosticView]=useState<{estimate:VisualEstimate;age:number}|null>(null);
  const focused=useRef(document.hasFocus());
  const providerRef=useRef<ModelProvider|null>(null);
  const [provider,setProvider]=useState<ModelProvider|null>(null);
  const clearDiagnosticCursor=()=>{diagnosticCursor.current=null;setDiagnosticView(null);};
  const [voiceMessage,setVoiceMessage]=useState('');
  const [autoVoice,setAutoVoice]=useState(false);
  const autoVoiceRef=useRef(false);

  const updateMode=(next:Mode)=>{const previous=modeRef.current;modeRef.current=next;setMode(next);if(previous!==next)log({kind:'state',previous,phase:phaseRef.current});};
  const setChoice=(next:Card|null)=>{pendingRef.current=next;setPending(next);};
  const invalidate=()=>{calibratedRef.current=false;setCalibrated(false);practiceEligibleRef.current=false;setPracticeEligible(false);setPracticeCount(0);setPracticeLast('');setAccuracy('');setResearchMetrics([]);};
  const resetDwell=()=>{setDwell(engine.current.reset());smoother.current.reset();setCursor(null);clearDiagnosticCursor();setResearchFrame(null);};
  const stop=(reason='Камера выключена. Выбор возможен вручную.',preserveError=false)=>{
    camera.current?.stop(); camera.current=null; calibration.current=null;experimentRef.current=false;setExperiment(false);setShowResearch(false);setResearchFrame(null);setResearchState('collecting');setResearchMetrics([]);
    invalidate(); resetDwell();setChoice(null);setTracking(false);lastValid.current=0;
    monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setShowPreview(false);eyeReady.current=false;eyesRef.current=null;setEyes(null);setEyeSetup(false);setupSince.current=0;frameStats.current=null;setFrameStatsView(null);providerRef.current=null;setProvider(null);
    mousePoint.current=null;lastSample.current=null;if(!preserveError)setPhase('stopped');updateMode('manual');setMessage(reason);
  };
  const pause=(reason='Управление взглядом на паузе. Для продолжения нажмите кнопку вручную.')=>{
    const current=modeRef.current;
    if(current==='calibrating')camera.current?.cancelExperiment?.();
    resetDwell();setChoice(null);calibration.current=null;
    if(current==='mouse'){mousePoint.current=null;updateMode('manual');}
    else if(camera.current){updateMode('camera-paused');}
    else updateMode('manual');
    setMessage(reason);
  };
  const publishPhrase=(phrase:string,confirmed:boolean)=>{
    setRequest(phrase);setVoiceMessage('');
    // Speech is local only and only if explicitly enabled.
    if(autoVoiceRef.current && !speakLocally(phrase))setVoiceMessage('Локальный русский голос недоступен. Сообщение остаётся на экране.');
    setChoice(null);resetDwell();
    setMessage((confirmed?'Сообщение подтверждено':'Сообщение выбрано сразу')+' и показано на экране. Для нового выбора посмотрите на нейтральную полосу.');
  };
  const activate=(id:string,fromDwell=false)=>{
    if(id==='pause'){pause();return;}
    const current=modeRef.current;
    // Practice is deliberately separate from messages and speech; even a
    // stray real card ID/confirmation can never publish a phrase here.
    if(current==='gaze-practice'){
      if(!fromDwell||!practiceEligibleRef.current)return;
      const card=PRACTICE_CARDS.find(c=>c.id===id&&id.startsWith('practice-'));
      if(card){setPracticeCount(n=>n+1);setPracticeLast(card.label);resetDwell();setMessage('Только тренировка: цель засчитана. Посмотрите на нейтральную полосу для нового выбора.');}
      return;
    }
    if(fromDwell&&current==='gaze'&&!calibratedRef.current)return;
    if(pendingRef.current){
      if(id==='confirm'){publishPhrase(pendingRef.current.phrase,true);}
      else if(id==='cancel'){setChoice(null);resetDwell();setMessage('Выбор отменён.');}
      return;
    }
    const card=CARDS.find(c=>c.id===id);
    if(card){
      if(selectionModeRef.current==='direct')publishPhrase(card.phrase,false);
      else{setChoice(card);resetDwell();setMessage('Проверьте выбранное сообщение. Подтвердите или отмените.');}
    }
  };
  const activateRef=useRef(activate);activateRef.current=activate;
  function feed(point:Point|null,raw:Point|null=point,display:Point|null=point) {
    const current=modeRef.current;
    if(!isCameraSelection(current)&&current!=='mouse')return;
    if(current==='gaze'&&!calibratedRef.current||current==='gaze-practice'&&!practiceEligibleRef.current)return;
    if(document.hidden){stop('Вкладка скрыта — камера выключена.');return;}
    setCursor(validPoint(display,innerWidth,innerHeight)?display:null);
    const hit=guardedHit(point,raw,innerWidth,innerHeight,classify);
    const result=engine.current.feed(hit,performance.now(),holdRef.current);
    setDwell(result);
    if(result.activation)activateRef.current(result.activation,true);
  }
  const receive=(point:Point|null,signal:Signal=point?'estimate':'no-estimate',latencyMs?:number,errorCode?:ErrorCode,eyeDebug?:EyeDebug,timing?:FrameTiming,visualOnly?:Point,research?:ResearchFrame)=>{
    const now=performance.now();
    // Camera processing may continue while an inactive window is paused, but
    // neither debug nor input state is repopulated until focus returns.
    if(!focused.current||document.hidden){setCursor(null);clearDiagnosticCursor();setResearchFrame(null);return;}
    diagnosticCursor.current=trackerRef.current==='webeyetrack'?visualEstimate(point,visualOnly,latencyMs,now,innerWidth,innerHeight):null;
    setDiagnosticView(diagnosticCursor.current?{estimate:diagnosticCursor.current,age:visualAge(diagnosticCursor.current,now)}:null);
    if(trackerRef.current==='webeyetrack'){frameStats.current={timing,latency:latencyMs};eyesRef.current=eyeDebug??null;if(eyeDebug?.ready&&!eyeReady.current){eyeReady.current=true;setEyeSetup(false);setMessage('Открытие глаз настроено. Теперь пройдите калибровку 9+4 точки.');}}
    if(experimentRef.current&&research&&point){
      lastResearch.current=now;setResearchState(research.state);setResearchFrame(research);
    }else setResearchFrame(null);
    const valid=validPoint(point,innerWidth,innerHeight);
    if(valid){lastValid.current=now;setTracking(true);}
    else setTracking(false);
    const actualSignal:Signal=valid?'estimate':point?'out-of-screen':signal;
    monitor.current.add(now,actualSignal,valid);
    const filtered=smoother.current.filter(valid?point:null,now,innerWidth,innerHeight,smoothRef.current);
    const display=rawRef.current?(valid?point:null):filtered;
    const intervalMs=lastSample.current===null?null:Math.max(0,Math.round(now-lastSample.current));
    lastSample.current=now;
    log({kind:'sample',signal:actualSignal,raw:normalized(point,innerWidth,innerHeight),filtered:normalized(filtered,innerWidth,innerHeight),
      intervalMs,target:calibration.current?calibration.current.index+1:null,targetSamples:calibration.current?.samples.length??0,targetRecords:calibration.current?.recorded??0,
      ...(Number.isFinite(latencyMs)?{latencyMs:Math.round(latencyMs!)}:{}),...(errorCode?{errorCode}:{}),...(eyeDebug?{eyes:eyeDebug}:{}),...(timing?{timing}:{}),...(experimentRef.current&&research?{research:{state:research.state,
      estimate:research.estimate?{left:normalized(research.estimate.left,1,1),right:normalized(research.estimate.right,1,1),fused:normalized(research.estimate.fused,1,1)}:null,
      ...(research.leftWeight!==undefined?{leftWeight:Math.round(research.leftWeight*1000)/1000,disagreementLimit:Math.round((research.disagreementLimit??0)*1000)/1000}:{})}}:{})},now);
    // Always show a real current estimate in setup/calibration, explicitly
    // uncalibrated. Never invent or clamp a point when no estimate exists.
    if(!isCameraSelection(modeRef.current)&&modeRef.current!=='mouse')setCursor(display);
    if(modeRef.current==='calibrating' && calibration.current){
      const c=calibration.current;
      const session=camera.current;
      const sample=session?.rawTraining&&c.index<TRAIN.length?point:(valid?point:null);
      const metricCount=c.metrics.length;const previousQuality=c.quality;
      const result=c.step(now,sample,innerWidth,innerHeight,p=>session?.record(p),
        (target,samples,index,ids)=>session?.completeTarget?.(target,samples,index,innerWidth,innerHeight,ids),experimentRef.current?research:undefined);
      updateCalProgress(now);
      if(c.quality&&c.quality!==previousQuality){
        const q=c.quality;
        log({kind:'target-quality',index:q.index,count:q.count,spreadPx:Math.round(q.spreadPx),spreadPct:Math.round(q.spreadPct*10)/10,attempts:q.attempts,accepted:q.accepted});
      }
      if(c.metrics.length>metricCount){
        const m=c.metrics[c.metrics.length-1];
        log({kind:'validation',index:c.index,medianPx:Number.isFinite(m.medianPx)?Math.round(m.medianPx):null,within18Pct:Math.round(m.within18Pct),count:m.count,pass:m.pass});
        if(c.experiment){const comparison=c.researchMetrics.at(-1)!;log({kind:'research-validation',comparison});}
      }
      if(result==='next'){setStep(c.index);smoother.current.reset();logTarget(c);}
      if(result==='passed'||result==='failed'){
        calibration.current=null;smoother.current.reset();
        if(result==='passed'){
          calibratedRef.current=true;setCalibrated(true);
          updateMode('camera-paused');setAccuracy(c.summary());setMessage('Проверка 4/4 пройдена. Выберите режим выбора, затем нажмите «Включить взгляд».');
        }else{
          invalidate();setAccuracy(c.summary());updateMode('camera-paused');
          const finished=c.index===TARGETS.length&&c.metrics.length===4;
          if(finished){practiceEligibleRef.current=true;setPracticeEligible(true);}
          const detail=c.index>=TARGETS.length?'Проверка четырёх точек не пройдена: ошибка слишком велика.':
            'Точка '+(c.index+1)+'/13: '+c.samples.length+'/'+c.config.requiredSamples+' измерений'+
            (c.recordLimit!==undefined&&c.index<TRAIN.length?' · образцы '+c.recorded+'/'+c.recordLimit:'')+'. '+signalText(monitor.current.snapshot(now).signal);
          setMessage(c.failure||('Калибровка не пройдена. '+detail+(finished?' Можно проверить удержание в тренировке без сообщений или повторить калибровку.':' Поправьте свет и положение камеры; повторите.')));
        }
        if(c.experiment){setResearchMetrics([...c.researchMetrics]);if(result==='failed'&&c.index<TRAIN.length)session?.cancelExperiment?.();}
      }
    }else if(isCameraSelection(modeRef.current))feed(filtered,valid?point:null,display);
  };
  const receiveRef=useRef(receive);receiveRef.current=receive;

  async function startCamera(){
    if(starting||camera.current)return;
    focused.current=document.hasFocus();
    const session:GazeSession=trackerRef.current==='webeyetrack'?new WebEyeTrackSession():new CameraSession();camera.current=session;setStarting(true);updateMode('starting');
    resetDwell();invalidate();setChoice(null);lastSample.current=null;monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setMessage('Загрузка локальной модели и запрос камеры. Микрофон не запрашивается.');
    try{
      const ok=await session.start((p,signal,latency,code,eyes,timing,visual,research)=>{if(camera.current===session)receiveRef.current(p,signal,latency,code,eyes,timing,visual,research);},
        (message,code)=>{if(camera.current===session){setPhase(phaseRef.current,code??'unknown');stop(message,true);}},
        phase=>{if(camera.current===session)setPhase(phase);},info=>{if(camera.current===session){providerRef.current=info;setProvider(info);log({kind:'provider',provider:info});}});
      if(ok&&camera.current===session){updateMode('camera-ready');setMessage(session.beginEyeSetup?'Камера включена. Сначала настройте открытие глаз, затем калибровку.':'Камера включена. Откройте предпросмотр, разместите лицо по центру кадра и начните калибровку.');}
    }catch(error){
      if(camera.current===session){setPhase(error instanceof EngineError?error.phase:phaseRef.current,error instanceof EngineError?error.code:'unknown');stop(error instanceof Error?'Камера недоступна: '+error.message:'Камера недоступна.',true);}
    }finally{setStarting(false);}
  }
  function changeExperiment(enabled:boolean){
    const session=camera.current;if(!session?.setExperiment||modeRef.current==='calibrating')return;
    if(isCameraSelection(modeRef.current))pause();
    experimentRef.current=enabled;setExperiment(enabled);setShowResearch(false);setResearchFrame(null);setResearchState('collecting');setResearchMetrics([]);
    session.setExperiment(enabled);if(enabled)invalidate();
    resetDwell();setMessage(enabled?'Эксперимент включён: пройдите 9+4 точки. Карточками по-прежнему управляет только базовый движок.':'Эксперимент выключен.');recordSettings();
  }
  function toggleResearch(){if(isCameraSelection(modeRef.current))pause('Экспериментальная отладка изменена; выбор на паузе.');setShowResearch(v=>!v);}
  function startEyeSetup(){
    const session=camera.current;if(!session?.beginEyeSetup||!['camera-ready','camera-paused','gaze','gaze-practice'].includes(modeRef.current))return;
    pause('Смотрите естественно на центр экрана, не нужно специально моргать или широко открывать глаза.');invalidate();eyesRef.current=null;setEyes(null);eyeReady.current=false;setEyeSetup(true);setupSince.current=performance.now();setResearchFrame(null);setResearchState('collecting');session.beginEyeSetup();
  }
  async function startCalibration(){
    const session=camera.current;
    if(!session||(session.beginEyeSetup&&!eyeReady.current)||!['camera-ready','camera-paused','gaze','gaze-practice','calibrating'].includes(modeRef.current))return;
    invalidate();resetDwell();setChoice(null);setResearchState('collecting');updateMode('calibrating');
    calibration.current=null;setStep(0);setCalProgress({samples:0,recorded:0,limit:session.calibrationRecordLimit??0,remaining:Math.ceil(TARGET_TIMEOUT/1000),continuous:0,settling:CALIBRATION_PROFILES[calProfileRef.current].settleMs,quality:null});setMessage('Смотрите только на жёлтую точку, не следите за курсором. Переходы автоматические.');
    try{
      await session.clear();
      if(camera.current===session&&modeRef.current==='calibrating'){calibration.current=new Calibration(performance.now(),!!session.rawTraining,session.calibrationRecordLimit,calProfileRef.current,experimentRef.current);recordSettings();logTarget(calibration.current);}
    }catch{if(camera.current===session)pause('Не удалось очистить калибровку. Повторите попытку.');}
  }
  function changeSelectionMode(next:SelectionMode){
    if(next===selectionModeRef.current)return;
    if(isCameraSelection(modeRef.current)||modeRef.current==='mouse')pause('Режим выбора изменён. Включите взгляд заново.');
    selectionModeRef.current=next;setSelectionMode(next);setChoice(null);resetDwell();
    setMessage(next==='direct'?'Выбор без подтверждения: фраза сразу появится на экране.':'Выбор с подтверждением: понадобится отдельное подтверждение.');
    recordSettings();
  }
  function enablePractice(){
    if(!camera.current||!practiceEligibleRef.current||calibratedRef.current||!['camera-paused','camera-ready'].includes(modeRef.current))return;
    resetDwell();setChoice(null);setShowPreview(false);setPracticeCount(0);setPracticeLast('');if('speechSynthesis' in window)speechSynthesis.cancel();updateMode('gaze-practice');
    setMessage('Только тренировка, без сообщений и озвучивания. Смотрите сначала на нейтральную полосу, затем на пронумерованную цель.');
  }
  function enableGaze(){
    if(!camera.current||!calibratedRef.current||!['camera-paused','camera-ready'].includes(modeRef.current))return;
    resetDwell();setChoice(null);setShowPreview(false);updateMode('gaze');setMessage('Посмотрите на нейтральную полосу, затем удерживайте взгляд на карточке '+(holdRef.current/1000).toLocaleString('ru-RU')+' с. '+(selectionModeRef.current==='direct'?'Фраза появится сразу, без подтверждения.':'Затем подтвердите выбор.'));
  }
  function togglePreview(next:boolean){
    if(isCameraSelection(modeRef.current))pause('Предпросмотр изменён. Выбор на паузе; для продолжения включите взгляд вручную.');
    setShowPreview(next);
  }
  function switchTracker(next:EngineId){
    if(next===trackerRef.current)return;
    log({kind:'switch',to:next});
    stop('Движок изменён. Камера и старая калибровка сброшены; включите камеру и пройдите проверку заново.');
    trackerRef.current=next;setTrackerId(next);
  }
  function changeSmooth(next:SmoothProfile){smoothRef.current=next;setSmoothProfile(next);resetDwell();if(isCameraSelection(modeRef.current))pause('Сглаживание изменено. Включите взгляд заново.');recordSettings();}
  function changeRaw(next:boolean){rawRef.current=next;setShowRaw(next);resetDwell();if(isCameraSelection(modeRef.current))pause('Отладочный курсор изменён. Включите взгляд заново.');recordSettings();}
  function mouseMode(){
    stop('Режим тренировки. Камера не используется.');
    updateMode('mouse');setMessage('Тренировка мышью: наведите курсор на нейтральную полосу, затем удерживайте над карточкой.');
  }

  useEffect(()=>{
    const interval=window.setInterval(()=>{
      const now=performance.now();
      if(modeRef.current==='mouse')feed(mousePoint.current);
      else if(isCameraSelection(modeRef.current)){
        const expired=engine.current.expire(now);
        if(expired){setDwell(expired);setCursor(null);}
      }
      if(modeRef.current!=='mouse'&&modeRef.current!=='manual'&&now-lastValid.current>650){setTracking(false);setCursor(null);smoother.current.reset();}
      if(now-lastResearch.current>650)setResearchFrame(null);
      if(diagnosticCursor.current){
        if(!focused.current||visualExpired(diagnosticCursor.current,now))clearDiagnosticCursor();
        else setDiagnosticView({estimate:diagnosticCursor.current,age:visualAge(diagnosticCursor.current,now)});
      }
      if(now-lastDiagnosticUpdate.current>=200){
        lastDiagnosticUpdate.current=now;
        recorder.current.tick(now);const nextRecord=recorder.current.status(now);setRecordStatus(prev=>prev.active===nextRecord.active&&prev.count===nextRecord.count&&prev.elapsedMs===nextRecord.elapsedMs&&prev.reason===nextRecord.reason?prev:nextRecord);
        if(camera.current){
          const snap=monitor.current.snapshot(now);setDiagnostic(snap);setEyes(snap.signal==='stale'?null:eyesRef.current);setFrameStatsView(frameStats.current);updateCalProgress(now);
          if(setupSince.current&&!eyeReady.current&&now-setupSince.current>20000){setupSince.current=0;setEyeSetup(false);setMessage('Настройка не завершена. Проверьте видимость обоих глаз, положение и свет; нажмите настройку повторно.');}
          setPhaseElapsed(Math.max(0,Math.floor((now-phaseSince.current)/1000)));
          log({kind:'signal',signal:snap.signal,fps:snap.fps,valid:snap.valid,total:snap.total},now);
        }
      }
      if(modeRef.current==='calibrating'&&calibration.current&&now-calibration.current.started>TARGET_TIMEOUT){
        const c=calibration.current;const snap=monitor.current.snapshot(now);
        invalidate();pause(c.timeoutMessage()||'Калибровка остановлена: точка '+(c.index+1)+'/13, '+c.samples.length+'/'+c.config.requiredSamples+' измерений'+(c.recordLimit!==undefined&&c.index<TRAIN.length?' · образцы '+c.recorded+'/'+c.recordLimit:'')+'. '+signalText(snap.signal)+' Проверьте кадр и повторите калибровку.');
      }
    },80);
    const move=(e:PointerEvent)=>{if(modeRef.current==='mouse')mousePoint.current={x:e.clientX,y:e.clientY};};
    const leave=()=>{mousePoint.current=null;};
    const hidden=()=>{if(document.hidden){stop('Вкладка скрыта — камера выключена.');endRecording('hidden');}};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();stop('Остановлено клавишей Escape.');}};
    const resize=()=>{recordSettings();if(camera.current){if(experimentRef.current){camera.current.setExperiment?.(true);setResearchState('collecting');}invalidate();pause('Размер окна изменился. Нужна повторная калибровка.');}else resetDwell();};
    const blur=()=>{focused.current=false;clearDiagnosticCursor();setCursor(null);setResearchFrame(null);if(['mouse','gaze','gaze-practice','calibrating'].includes(modeRef.current))pause('Окно потеряло фокус. Выбор приостановлен.');};
    const focus=()=>{focused.current=true;};
    window.addEventListener('pointermove',move);document.documentElement.addEventListener('pointerleave',leave);
    window.addEventListener('keydown',key);window.addEventListener('resize',resize);window.addEventListener('blur',blur);window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',hidden);
    return ()=>{clearInterval(interval);camera.current?.stop();window.removeEventListener('pointermove',move);
      document.documentElement.removeEventListener('pointerleave',leave);window.removeEventListener('keydown',key);
      window.removeEventListener('resize',resize);window.removeEventListener('blur',blur);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',hidden);};
  // Callbacks read refs, so the timer/listeners deliberately install once.
  },[]);

  const practiceActive=mode==='gaze-practice';
  const gazeActive=isCameraSelection(mode)||mode==='mouse';
  const cameraOn=mode!=='manual'&&mode!=='mouse';
  const researchSignal=researchState==='ready'?(researchFrame?.estimate?.fused?'Объединённая оценка есть':researchFrame?.estimate?.left&&researchFrame.estimate.right?'Оценки расходятся — Σ скрыта':'Нет свежей парной оценки'):'';

  const calConfig=CALIBRATION_PROFILES[calProfile];
  const collectionProgress=Math.min(1,calProgress.samples/calConfig.requiredSamples,calProgress.continuous/calConfig.spanMs);
  const haloPhase=calProgress.settling>0?'settling':calProfile==='precise'&&step<TRAIN.length&&calProgress.limit>0&&calProgress.recorded<calProgress.limit?'recording':'collecting';
  const haloProgress=Math.max(0,Math.min(100,Math.round(100*(haloPhase==='settling'?1-calProgress.settling/calConfig.settleMs:haloPhase==='recording'?calProgress.recorded/calProgress.limit:collectionProgress))));
  return <main className={'shell'+(isCameraSelection(mode)?' camera-selecting':'')}>
    <div inert={mode==='calibrating'}>
    <header className="header"><div><p className="eyebrow">SRW · ВЗГЛЯД</p><h1>Доска общения</h1></div>
      <span className={'indicator '+(gazeActive?'on':'')}>{mode==='mouse'?'Тренировка':practiceActive?'Тренировка взгляда':mode==='gaze'?'Взгляд активен':cameraOn?'Камера / настройка':'Ручной режим'}</span>
    </header>
    <div className="toolbar" aria-label="Управление">
      <label className="hold">Движок <select aria-label="Движок взгляда" value={trackerId} onChange={e=>switchTracker(e.target.value as EngineId)}>
        <option value="webgazer">WebGazer (базовый)</option><option value="webeyetrack">WebEyeTrack (эксперимент)</option>
      </select></label>
      {!cameraOn && <button onClick={startCamera} disabled={starting}>Включить камеру</button>}
      {cameraOn && mode!=='starting' && trackerId==='webeyetrack'&&mode!=='calibrating'&&<button onClick={startEyeSetup}>{eyeSetup?'Повторить настройку глаз':'Настроить открытие глаз'}</button>}
      {cameraOn && mode!=='starting' && <button onClick={startCalibration} disabled={mode==='calibrating'||(trackerId==='webeyetrack'&&!eyeReady.current)}>Калибровка</button>}
      {cameraOn&&<button aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>}
      {cameraOn && calibrated && !isCameraSelection(mode) && mode!=='calibrating' && <button className="primary" onClick={enableGaze}>Включить взгляд</button>}
      {cameraOn&&practiceEligible&&!calibrated&&!gazeActive&&mode!=='starting'&&mode!=='calibrating'&&<button className="practice-start" onClick={enablePractice}>Тренировка взглядом (без сообщений)</button>}
      {gazeActive && <button onClick={()=>pause()}>Пауза</button>}
      <button onClick={mouseMode} disabled={cameraOn||mode==='mouse'||starting}>Тренировка мышью</button>
      {cameraOn && <button className="stop" onClick={()=>stop()}>Выключить камеру (Esc)</button>}
      {mode==='mouse' && <button onClick={()=>stop()}>Выйти из тренировки (Esc)</button>}
      <label className="hold selection-mode">Выбор <select aria-label="Режим выбора" value={selectionMode} onChange={e=>changeSelectionMode(e.target.value as SelectionMode)}>
        <option value="confirm">С подтверждением</option><option value="direct">Сразу, без подтверждения</option>
      </select></label>
      <label className="hold">Удержание <select aria-label="Время удержания" value={hold} onChange={e=>{const value=Number(e.target.value);holdRef.current=value;setHold(value);resetDwell();}}>
        <option value={1000}>1 с</option><option value={1500}>1,5 с</option><option value={2000}>2 с</option><option value={3000}>3 с</option>
      </select></label>
    </div>
    {cameraOn&&mode!=='starting'&&!isCameraSelection(mode)&&<div className="cal-profile"><label htmlFor="cal-profile">Режим калибровки </label><select id="cal-profile" value={calProfile} disabled={mode==='calibrating'} onChange={e=>{const profile=e.target.value as CalibrationProfile;calProfileRef.current=profile;setCalProfile(profile);if(calibratedRef.current||practiceEligibleRef.current){camera.current?.cancelExperiment?.();setResearchState('collecting');invalidate();resetDwell();setMessage('Режим изменён. Пройдите калибровку заново.');}recordSettings();}}>
      <option value="quick">Быстрая (обычная)</option><option value="precise">Точная (медленнее)</option>
    </select><small>{calProfile==='precise'?'1,5 с на перевод взгляда + 2 с сбора; 13 точек. У WebGazer дополнительно 5 образцов перед сбором. При нестабильных измерениях возможен повтор.':'0,8 с на перевод взгляда + 1,1 с сбора; 13 точек.'}</small></div>}
    {cameraOn&&calibrated&&!gazeActive&&<p className="selection-guide">После проверки 4/4 нажмите «Включить взгляд»: нейтральная полоса → удержание карточки → нейтральная полоса для нового выбора. {selectionMode==='direct'?'Без повторного подтверждения.':'С подтверждением.'}</p>}
    <p className="status" role="status">{message}{isCameraSelection(mode)&&!tracking?' · Нет сигнала, выбор остановлен.':''}</p>
    {(cameraOn||phaseError)&&<div className="startup-status"><strong>Этап: {phaseText[startupPhase]}{mode==='starting'?' · '+phaseElapsed+' с':''}</strong>{phaseError&&<span>Ошибка: {phaseError}</span>}</div>}
    <details className="record-controls" onToggle={()=>{if(isCameraSelection(modeRef.current))pause('Отладочная панель открыта. Выбор на паузе.');}}>
      <summary>Запись диагностики и сглаживание{recordStatus.active?' · ● Запись идёт':''}</summary>
      <p>Запись по кнопке содержит персональные координаты взгляда и технические данные. Без видео, аудио, текста сообщений, кадров лица. Только в памяти страницы; не отправляется автоматически. До 3 минут / 8000 событий.</p>
      <div className="debug-buttons">
       <button disabled={recordStatus.active||recordStatus.reason!==null||recordStatus.count>0} onClick={beginRecording}>Начать запись</button>
       <button disabled={!recordStatus.active} onClick={()=>endRecording()}>Остановить запись</button>
       <button disabled={recordStatus.active||recordStatus.reason===null} onClick={downloadRecording}>Скачать JSON</button>
       <button disabled={!recordStatus.active&&recordStatus.reason===null&&recordStatus.count===0} onClick={clearRecording}>Удалить запись</button>
       <span>{recordStatus.active?'● Запись':recordStatus.reason?'Запись остановлена':'Запись выключена'} · {Math.round(recordStatus.elapsedMs/1000)} с · {recordStatus.count} событий</span>
      </div>
      <div className="debug-buttons">
       <label className="hold">Сглаживание взгляда <select aria-label="Сглаживание взгляда" value={smoothProfile} onChange={e=>changeSmooth(e.target.value as SmoothProfile)}><option value="balanced">Стабильное</option><option value="responsive">Быстрое</option><option value="off">Выключено</option></select></label>
       <label><input type="checkbox" checked={showRaw} onChange={e=>changeRaw(e.target.checked)}/> Показывать сырой курсор (не меняет фильтр выбора)</label>
      </div>
      <p>Калибровка и четыре проверочные точки всегда используют исходные оценки движка. Оба движка используют выбранное дополнительное сглаживание курсора и выбора; WebEyeTrack сохраняет внутренний фильтр Калмана. Сырые измерения для калибровки не меняются.</p>
    </details>
    {cameraOn&&<div className="signal-status"  data-signal={diagnostic.signal}><strong>{signalText(diagnostic.signal)}</strong><span>Измерения: {diagnostic.fps}/с · в экране {diagnostic.valid}/{diagnostic.total} · {calibrated?'калибровано':practiceActive?'только тренировка, сообщения отключены':'сырая оценка, выбор отключён'}</span></div>}
    {cameraOn&&trackerId==='webeyetrack'&&mode!=='starting'&&!isCameraSelection(mode)&&<div className="signal-status" data-eye-status={eyes?.status??'unknown'}><strong>{eyeReady.current?'Открытие глаз настроено':eyeSetup?'Настройка глаз: '+(eyes?.count??0)+'/16':'Нужна настройка открытия глаз'}</strong><span>Левый: {eyes?.left?.toFixed(3)??'—'} / порог {eyes?.leftThreshold?.toFixed(3)??'—'} · правый: {eyes?.right?.toFixed(3)??'—'} / порог {eyes?.rightThreshold?.toFixed(3)??'—'} · закрытие (оценка): {eyes?.leftBlink?.toFixed(2)??'—'} / {eyes?.rightBlink?.toFixed(2)??'—'}</span>{frameStatsView?.timing&&<span>Последний кадр: {Math.round(frameStatsView.latency??0)} мс · лицо {frameStatsView.timing.detectorMs} · подготовка {frameStatsView.timing.preprocessMs} · CNN {frameStatsView.timing.cnnMs} мс (кадры старше 650 мс отклоняются)</span>}</div>}
    {cameraOn&&provider&&!isCameraSelection(mode)&&<div className="signal-status" data-provider={provider.backend}><strong>CNN: {provider.backend.toUpperCase()}{provider.simd?' SIMD':''} · {provider.threads} поток</strong><span>Проверочный запуск {provider.warmupMs} мс{provider.fallback?' · резервный CPU ('+provider.fallback+')':''}</span></div>}
    {cameraOn&&trackerId==='webeyetrack'&&mode!=='starting'&&!isCameraSelection(mode)&&<section className="research-report">
      <label><input type="checkbox" checked={experiment} onChange={e=>changeExperiment(e.target.checked)}/> Эксперимент: два глаза (только диагностика)</label>
      {experiment&&<><label><input type="checkbox" checked={showResearch} onChange={toggleResearch}/> Показать оценки Л / П / Σ</label><small>{researchText[researchState]}. {researchSignal}. Л — левый глаз, П — правый, Σ — объединение. Не управляют карточками.</small></>}
    </section>}
    {experiment&&!isCameraSelection(mode)&&researchMetrics.length>0&&<ResearchReport metrics={researchMetrics}/>}
    {accuracy&&!isCameraSelection(mode)&&<p className="accuracy" role="status">{trackerId==='webgazer'?'WebGazer':'WebEyeTrack'}: {accuracy}</p>}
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
    <footer>Исследовательский прототип. Не является медицинским устройством, вызовом помощи или единственным способом общения. Сообщения остаются на этом экране. Кадры и калибровка не отправляются на сервер. <a href="./licenses/index.html">Исходники и лицензии</a>.</footer>
    </div>
    {cameraOn&&showPreview&&mode!=='calibrating'&&<CameraPreview session={camera.current} onHide={()=>togglePreview(false)}/>}
    {mode==='calibrating'&&<div className={'calibration '+(showPreview?(TARGETS[step][0]>.65?'preview-left':'preview-right'):'')} role="dialog" aria-modal="true" aria-label="Калибровка взгляда">
      <div className="calibration-actions">
       <button className="calibration-action" aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>
       <button className="calibration-action" onClick={startCalibration}>Начать заново</button>
       {experiment&&<button className="calibration-action" onClick={toggleResearch}>{showResearch?'Скрыть Л/П/Σ':'Показать Л/П/Σ'}</button>}
       {recordStatus.active&&<button className="calibration-action recording-stop" onClick={()=>endRecording()}>● Стоп записи</button>}
       <button autoFocus className="stop calibration-stop" onClick={()=>stop('Калибровка отменена. Камера выключена.')}>Стоп (Esc)</button>
      </div>
      <div className="calibration-caption"><strong>{step<TRAIN.length?'Калибровка':'Проверка точности'} · {step+1}/{TARGETS.length} · {calProfile==='precise'?'точная':'быстрая'}</strong><br/><b>Смотрите только на жёлтую точку, не на курсор.</b> {step<TRAIN.length?(trackerId==='webeyetrack'?'Голубое кольцо — предварительная оценка до настройки; совпадать не обязана.':'Голубое кольцо — оценка обучаемой модели; совпадать пока не обязана.'):'Голубое кольцо — оценка после настройки. Эти 4 точки не обучают модель, проверка по исходным измерениям.'} Внешний круг цели показывает ход сбора. Янтарная оценка не засчитывается.</div>
      <div className="calibration-debug" data-signal={diagnostic.signal}>
        <strong>{signalText(diagnostic.signal)}</strong>
        {experiment&&<span>{researchText[researchState]} {researchSignal} (только диагностика)</span>}
        {trackerId==='webeyetrack'&&<span>Левый глаз: {eyes?.left?.toFixed(3)??'—'} / {eyes?.leftThreshold?.toFixed(3)??'—'} · правый: {eyes?.right?.toFixed(3)??'—'} / {eyes?.rightThreshold?.toFixed(3)??'—'}</span>}
        {calProgress.settling>0&&<span>Перевод взгляда · {(calProgress.settling/1000).toFixed(1)} с</span>}
        <span>{Math.min(calProgress.samples,CALIBRATION_PROFILES[calProfile].requiredSamples)}/{CALIBRATION_PROFILES[calProfile].requiredSamples} измерений · {Math.round(calProgress.continuous)} / {CALIBRATION_PROFILES[calProfile].spanMs} мс · осталось {calProgress.remaining} с</span>
        {calProgress.quality&&<span className={calProgress.quality.accepted?'':'quality-warn'}>Точка {calProgress.quality.index}: разброс {Math.round(calProgress.quality.spreadPx)} px (80% оценок, не ошибка){calProgress.quality.accepted?'':' · повтор сбора '+calProgress.quality.attempts+'/3; смотрите спокойно'}</span>}
        {step<TRAIN.length&&calProgress.limit>0&&<span>Образцы WebGazer: {calProgress.recorded}/{calProgress.limit}</span>}
        <progress value={Math.min(calProgress.samples,CALIBRATION_PROFILES[calProfile].requiredSamples)} max={CALIBRATION_PROFILES[calProfile].requiredSamples} aria-label="Прогресс измерений"/>
      </div>
      <span className="calibration-target" style={{left:TARGETS[step][0]*100+'%',top:TARGETS[step][1]*100+'%'}}>
        <svg className="target-halo" data-phase={haloPhase} data-progress={haloProgress} viewBox="0 0 76 76" aria-hidden="true">
          <circle className="target-halo-track" cx="38" cy="38" r="32" />
          <circle className="target-halo-progress" cx="38" cy="38" r="32" pathLength="100" strokeDasharray={haloProgress+' 100'} />
        </svg>
      </span>
      {showPreview&&<CameraPreview session={camera.current} side={TARGETS[step][0]>.65?'left':'right'} onHide={()=>togglePreview(false)}/>}
    </div>}
    {diagnosticView&&cameraOn&&focused.current&&(()=>{
      const {estimate,age}=diagnosticView;const direction=visualDirection(estimate.point,innerWidth,innerHeight);
      const label=(estimate.stale?'Устаревшая оценка':'Оценка вне экрана')+' · '+age+' мс · только отладка';
      return direction?<div className={'visual-offscreen '+(estimate.stale?'stale':'')} aria-hidden="true">{direction}<br/>{label}</div>:
       <><span className="cursor diagnostic-cursor" style={{left:estimate.point.x,top:estimate.point.y}} aria-hidden="true"/><div className="visual-offscreen stale" aria-hidden="true">{label}</div></>;
    })()}
    {experiment&&showResearch&&cameraOn&&focused.current&&researchFrame?.estimate&&(['left','right','fused'] as const).map(method=>{
      const p=researchFrame.estimate?.[method];if(!p||p.x<0||p.y<0||p.x>=1||p.y>=1)return null;
      return <span key={method} className={'research-cursor '+method} style={{left:p.x*innerWidth,top:p.y*innerHeight}} aria-hidden="true">{method==='left'?'Л':method==='right'?'П':'Σ'}</span>;
    })}
    {cursor&&(gazeActive||cameraOn)&&<span className={'cursor '+(cameraOn&&!isCameraSelection(mode)?'raw-cursor':'')} style={{left:cursor.x,top:cursor.y}} aria-hidden="true"/>}
  </main>;
}
