import {ComplementaryGaze} from '../gaze/complementary';
import type {ResearchFrame,ResearchComparison,ResearchState} from '../gaze/binocular';
import {visualEstimate,visualExpired,visualAge,type VisualEstimate} from '../gaze/visualEstimate';
import type {EyeDebug} from '../gaze/eyeOpening';
import type {FrameTiming,ModelProvider} from '../Camera/session';
import {centralPageCards,centralViewport,CENTRAL_PAGES,type BoardLayout} from './centralLayout';
import {SessionOwner} from '../Camera/sessionOwner';
import {inputSample} from '../Camera/sample';
import { useEffect, useRef, useState } from 'react';
import type { Card } from '../Card/ActionCard';
import { CameraSession } from '../Camera/Camera';
import { WebEyeTrackSession } from '../Camera/WebEyeTrackSession';
import {EngineError,type EngineId,type GazeSession,type Signal,type EnginePhase,type ErrorCode} from '../Camera/session';
import {GazeSmoother,type SmoothProfile} from '../gaze/smoothing';
import {GazeRecorder,browserCapabilities,normalized,type DiagnosticEvent,type RecordingStatus} from '../gaze/recorder';
import { Dwell,guardedHit, type DwellResult, type Point, validPoint } from '../gaze/dwell';
import { SignalMonitor,initialSignal,signalText } from '../gaze/diagnostic';
import { Calibration, TARGETS, TRAIN, TARGET_TIMEOUT,CALIBRATION_PROFILES,type CalibrationProfile,type TargetQuality } from '../gaze/calibration';

import {CARDS,PRACTICE_CARDS,classify,speakLocally,isCameraSelection,type Mode,type SelectionMode} from './selection';
type Payload<T=DiagnosticEvent> = T extends DiagnosticEvent ? Omit<T,'engine'|'mode'> : never;

export function useGazeController() {
  const [mode,setMode]=useState<Mode>('manual');
  const modeRef=useRef<Mode>('manual');
  const [message,setMessage]=useState('Камера выключена. Доступны мышь, касание и клавиатура.');
  const [pending,setPending]=useState<Card|null>(null);
  const pendingRef=useRef<Card|null>(null);
  const [request,setRequest]=useState('');
  const [boardLayout,setBoardLayout]=useState<BoardLayout>('central');
  const layoutRef=useRef<BoardLayout>('central');
  const [boardPage,setBoardPage]=useState(0);
  const pageRef=useRef(0);
  const resetPage=()=>{pageRef.current=0;setBoardPage(0);};
  const [selectionMode,setSelectionMode]=useState<SelectionMode>('direct');
  const selectionModeRef=useRef<SelectionMode>('direct');
  const [practiceEligible,setPracticeEligible]=useState(false);
  const practiceEligibleRef=useRef(false);
  const [practiceCount,setPracticeCount]=useState(0);
  const [practiceLast,setPracticeLast]=useState('');
  const [hold,setHold]=useState(1500);
  const holdRef=useRef(1500);
  const [dwell,setDwell]=useState<DwellResult>({target:null,progress:0,activation:null,locked:true});
  const engine=useRef(new Dwell());
  const camera=useRef(new SessionOwner<GazeSession>());
  const [trackerId,setTrackerId]=useState<EngineId>('webeyetrack');
  const trackerRef=useRef<EngineId>('webeyetrack');
  const [accuracy,setAccuracy]=useState('');
  const [experiment,setExperiment]=useState(false);
  const experimentRef=useRef(false);
  const [showResearch,setShowResearch]=useState(false);
  const [researchFrame,setResearchFrame]=useState<ResearchFrame|null>(null);
  const [researchState,setResearchState]=useState<ResearchState>('collecting');
  const [researchMetrics,setResearchMetrics]=useState<ResearchComparison[]>([]);
  const lastResearch=useRef(0);
  const hybrid=useRef(new ComplementaryGaze());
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
  const calibrationGeneration=useRef(0);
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
  const resetDwell=()=>{hybrid.current.reset();setDwell(engine.current.reset());smoother.current.reset();setCursor(null);clearDiagnosticCursor();setResearchFrame(null);};
  const stop=(reason='Камера выключена. Выбор возможен вручную.',preserveError=false)=>{
    camera.current.stop();setStarting(false);calibrationGeneration.current++; calibration.current=null;experimentRef.current=false;setExperiment(false);setShowResearch(false);setResearchFrame(null);setResearchState('collecting');setResearchMetrics([]);
    invalidate(); resetDwell();setChoice(null);setTracking(false);lastValid.current=0;
    monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setShowPreview(false);eyeReady.current=false;eyesRef.current=null;setEyes(null);setEyeSetup(false);setupSince.current=0;frameStats.current=null;setFrameStatsView(null);providerRef.current=null;setProvider(null);
    mousePoint.current=null;lastSample.current=null;if(!preserveError)setPhase('stopped');updateMode('manual');setMessage(reason);
  };
  const pause=(reason='Управление взглядом на паузе. Для продолжения нажмите кнопку вручную.')=>{
    const current=modeRef.current;
    if(current==='calibrating')camera.current.session?.cancelExperiment?.();
    resetDwell();setChoice(null);calibrationGeneration.current++;calibration.current=null;
    if(current==='mouse'){mousePoint.current=null;updateMode('manual');}
    else if(camera.current.session){updateMode('camera-paused');}
    else updateMode('manual');
    setMessage(reason);
  };
  const publishPhrase=(phrase:string,confirmed:boolean)=>{
    setRequest(phrase);setVoiceMessage('');
    // Speech is local only and only if explicitly enabled.
    setChoice(null);resetDwell();
    if(autoVoiceRef.current && !speakLocally(phrase))setVoiceMessage('Локальный русский голос недоступен. Сообщение остаётся на экране.');
    setMessage((confirmed?'Сообщение подтверждено':'Сообщение выбрано сразу')+' и показано на экране. Для нового выбора посмотрите на нейтральную полосу.');
  };
  const activate=(id:string,fromDwell=false)=>{
    if(id==='pause'){pause();return;}
    const current=modeRef.current;
    if(isCameraSelection(current)&&layoutRef.current==='central'){
      const allowed=centralPageCards(pageRef.current,current==='gaze-practice',!!pendingRef.current);
      if(!allowed.some(card=>card?.id===id))return;
      if(id==='more'){
        if(fromDwell&&(current==='gaze'?!calibratedRef.current:!practiceEligibleRef.current))return;
        pageRef.current=(pageRef.current+1)%CENTRAL_PAGES;setBoardPage(pageRef.current);
        resetDwell();setMessage('Группа изменена. Посмотрите на нейтральную полосу.');return;
      }
    }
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
  function finishCalibration(c:Calibration,result:'passed'|'failed',now:number){
        if(calibration.current!==c)return;
        const session=camera.current.session;
        calibration.current=null;smoother.current.reset();
        if(result==='passed'){
          calibratedRef.current=true;setCalibrated(true);
          updateMode('camera-paused');setAccuracy(c.summary());setMessage('Проверка 4/4 пройдена. Нажмите «Включить взгляд»; по умолчанию фраза выбирается без подтверждения.');
        }else{
          invalidate();setAccuracy(c.summary());updateMode('camera-paused');
          const finished=c.index===TARGETS.length&&c.metrics.length===4;
          if(finished){practiceEligibleRef.current=true;setPracticeEligible(true);}
          const detail=c.index>=TARGETS.length?'Проверка четырёх точек не пройдена: ошибка слишком велика.':
            'Точка '+(c.index+1)+'/13: '+c.samples.length+'/'+c.config.requiredSamples+' измерений'+
            (c.recordLimit!==undefined&&c.index<TRAIN.length?' · образцы '+c.recorded+'/'+c.recordLimit:'')+'. '+signalText(monitor.current.snapshot(now).signal);
          setMessage(c.failure||('Калибровка не пройдена. '+detail+(finished?' Можно проверить удержание в тренировке без сообщений или повторить калибровку.':' Поправьте свет и положение камеры; повторите.')));
        }
        if(c.experiment){setResearchMetrics([...c.researchMetrics]);if(result==='failed'&&c.index<TARGETS.length)session?.cancelExperiment?.();}
      }
  const receive=(point:Point|null,signal:Signal=point?'estimate':'no-estimate',latencyMs?:number,errorCode?:ErrorCode,eyeDebug?:EyeDebug,timing?:FrameTiming,visualOnly?:Point,research?:ResearchFrame)=>{
    const now=performance.now();
    const accepted=inputSample(point,signal,latencyMs);point=accepted.point;signal=accepted.signal;
    // Camera processing may continue while an inactive window is paused, but
    // neither debug nor input state is repopulated until focus returns.
    if(!focused.current||document.hidden){hybrid.current.reset();setCursor(null);clearDiagnosticCursor();setResearchFrame(null);return;}
    diagnosticCursor.current=trackerRef.current==='webeyetrack'?visualEstimate(point,visualOnly,latencyMs,now,innerWidth,innerHeight):null;
    setDiagnosticView(diagnosticCursor.current?{estimate:diagnosticCursor.current,age:visualAge(diagnosticCursor.current,now)}:null);
    if(trackerRef.current==='webeyetrack'){frameStats.current={timing,latency:latencyMs};eyesRef.current=eyeDebug??null;if(eyeDebug?.ready&&!eyeReady.current){eyeReady.current=true;setEyeSetup(false);setMessage('Шаг 3/4. Открытие глаз настроено. Нажмите «Калибровка» и смотрите только на жёлтые цели.');}}
    if(experimentRef.current&&research&&point){
      const f=research.estimate?.fused;
      const candidate=hybrid.current.update(point,f?{x:f.x*innerWidth,y:f.y*innerHeight}:null,now,innerWidth,innerHeight);
      if(research.estimate)research={...research,estimate:{...research.estimate,hybrid:candidate?{x:candidate.x/innerWidth,y:candidate.y/innerHeight}:null}};
      lastResearch.current=now;setResearchState(research.state);setResearchFrame(research);
    }else{hybrid.current.reset();setResearchFrame(null);}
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
      ...(Number.isFinite(latencyMs)?{latencyMs:Math.round(latencyMs!)}:{}),...(errorCode?{errorCode}:{}),...(eyeDebug?{eyes:eyeDebug}:{}),...(timing?{timing}:{}),...(experimentRef.current&&research&&point?{research:{state:research.state,
      estimate:research.estimate?{left:normalized(research.estimate.left,1,1),right:normalized(research.estimate.right,1,1),fused:normalized(research.estimate.fused,1,1),hybrid:normalized(research.estimate.hybrid??null,1,1)}:null,
      ...(research.leftWeight!==undefined?{leftWeight:Math.round(research.leftWeight*1000)/1000,disagreementLimit:Math.round((research.disagreementLimit??0)*1000)/1000}:{})}}:{})},now);
    // Always show a real current estimate in setup/calibration, explicitly
    // uncalibrated. Never invent or clamp a point when no estimate exists.
    if(!isCameraSelection(modeRef.current)&&modeRef.current!=='mouse')setCursor(display);
    if(modeRef.current==='calibrating' && calibration.current){
      const c=calibration.current;
      const session=camera.current.session;
      const sample=session?.rawTraining&&c.index<TRAIN.length?point:(valid?point:null);
      const metricCount=c.metrics.length;const previousQuality=c.quality;const index=c.index+1;const windowId=c.windowId;
      const result=c.step(now,sample,innerWidth,innerHeight,p=>(signal==='estimate'||signal==='no-estimate')?session?.record(p):false,
        (target,samples,index,ids)=>session?.completeTarget?.(target,samples,index,innerWidth,innerHeight,ids),experimentRef.current?research:undefined);
      log({kind:'calibration-frame',run:calibrationGeneration.current,index,window:c.collected?c.collectedWindow:windowId,collected:c.collected,frameId:point&&experimentRef.current&&research?research.frameId:null,result},now);
      updateCalProgress(now);
      if(c.quality&&c.quality!==previousQuality){
        const q=c.quality;
        log({kind:'target-quality',index:q.index,run:calibrationGeneration.current,window:c.collectedWindow,count:q.count,spreadPx:Math.round(q.spreadPx),spreadPct:Math.round(q.spreadPct*10)/10,attempts:q.attempts,accepted:q.accepted});
      }
      if(c.metrics.length>metricCount){
        const m=c.metrics[c.metrics.length-1];
        log({kind:'validation',index:c.index,medianPx:Number.isFinite(m.medianPx)?Math.round(m.medianPx):null,within18Pct:Math.round(m.within18Pct),count:m.count,pass:m.pass});
        if(c.experiment){const comparison=c.researchMetrics.at(-1)!;log({kind:'research-validation',comparison});}
      }
      if(result==='next'){setStep(c.index);smoother.current.reset();hybrid.current.reset();logTarget(c);}
      if(result==='passed'||result==='failed')finishCalibration(c,result,now);
    }else if(isCameraSelection(modeRef.current))feed(filtered,valid?point:null,display);
  };
  const receiveRef=useRef(receive);receiveRef.current=receive;

  async function startCamera(){
    if(camera.current.session)return;
    focused.current=document.hasFocus();
    const session:GazeSession=trackerRef.current==='webeyetrack'?new WebEyeTrackSession():new CameraSession();if(!camera.current.attach(session))return;setStarting(true);updateMode('starting');
    resetDwell();invalidate();setChoice(null);lastSample.current=null;monitor.current=new SignalMonitor();setDiagnostic(initialSignal);setMessage('Загрузка локальной модели и запрос камеры. Микрофон не запрашивается.');
    try{
      const ok=await session.start((p,signal,latency,code,eyes,timing,visual,research)=>{if(camera.current.owns(session))receiveRef.current(p,signal,latency,code,eyes,timing,visual,research);},
        (message,code)=>{if(camera.current.owns(session)){setPhase(phaseRef.current,code??'unknown');stop(message,true);}},
        phase=>{if(camera.current.owns(session))setPhase(phase);},info=>{if(camera.current.owns(session)){providerRef.current=info;setProvider(info);log({kind:'provider',provider:info});}});
      if(ok&&camera.current.owns(session)){updateMode('camera-ready');setMessage(session.beginEyeSetup?'Шаг 2/4. Разместите лицо по центру камеры и нажмите «Настроить открытие глаз».':'Шаг 2/3. Разместите лицо по центру кадра и начните калибровку.');}
    }catch(error){
      if(camera.current.owns(session)){setPhase(error instanceof EngineError?error.phase:phaseRef.current,error instanceof EngineError?error.code:'unknown');stop(error instanceof Error?'Камера недоступна: '+error.message:'Камера недоступна.',true);}
    }finally{if(camera.current.owns(session))setStarting(false);}
  }
  function changeExperiment(enabled:boolean){
    const session=camera.current.session;if(!session?.setExperiment||modeRef.current==='calibrating')return;
    if(isCameraSelection(modeRef.current))pause();
    experimentRef.current=enabled;setExperiment(enabled);setShowResearch(false);setResearchFrame(null);setResearchState('collecting');setResearchMetrics([]);
    session.setExperiment(enabled);if(enabled)invalidate();
    resetDwell();setMessage(enabled?'Эксперимент включён: пройдите 9+4 точки. Карточками по-прежнему управляет только базовый движок.':'Эксперимент выключен.');recordSettings();
  }
  function toggleResearch(){if(isCameraSelection(modeRef.current))pause('Экспериментальная отладка изменена; выбор на паузе.');setShowResearch(v=>!v);}
  function startEyeSetup(){
    const session=camera.current.session;if(!session?.beginEyeSetup||!['camera-ready','camera-paused','gaze','gaze-practice'].includes(modeRef.current))return;
    pause('Смотрите естественно на центр экрана, не нужно специально моргать или широко открывать глаза.');invalidate();eyesRef.current=null;setEyes(null);eyeReady.current=false;setEyeSetup(true);setupSince.current=performance.now();setResearchFrame(null);setResearchState('collecting');session.beginEyeSetup();
  }
  async function startCalibration(){
    const session=camera.current.session;
    if(!session||(session.beginEyeSetup&&!eyeReady.current)||!['camera-ready','camera-paused','gaze','gaze-practice','calibrating'].includes(modeRef.current))return;
    invalidate();resetDwell();setChoice(null);setResearchState('collecting');updateMode('calibrating');
    const generation=++calibrationGeneration.current;calibration.current=null;setStep(0);setCalProgress({samples:0,recorded:0,limit:session.calibrationRecordLimit??0,remaining:Math.ceil(TARGET_TIMEOUT/1000),continuous:0,settling:CALIBRATION_PROFILES[calProfileRef.current].settleMs,quality:null});setMessage('Смотрите только на жёлтую точку, не следите за курсором. Переходы автоматические.');
    try{
      await session.clear();
      if(camera.current.owns(session)&&generation===calibrationGeneration.current&&modeRef.current==='calibrating'){calibration.current=new Calibration(performance.now(),!!session.rawTraining,session.calibrationRecordLimit,calProfileRef.current,experimentRef.current);recordSettings();logTarget(calibration.current);}
    }catch{if(camera.current.owns(session)&&generation===calibrationGeneration.current)pause('Не удалось очистить калибровку. Повторите попытку.');}
  }
  function changeSelectionMode(next:SelectionMode){
    if(next===selectionModeRef.current)return;
    if(isCameraSelection(modeRef.current)||modeRef.current==='mouse')pause('Режим выбора изменён. Включите взгляд заново.');
    selectionModeRef.current=next;setSelectionMode(next);setChoice(null);resetDwell();
    setMessage(next==='direct'?'Выбор без подтверждения: фраза сразу появится на экране.':'Выбор с подтверждением: понадобится отдельное подтверждение.');
    recordSettings();
  }
  function changeLayout(layout:BoardLayout){
    if(isCameraSelection(modeRef.current))pause();layoutRef.current=layout;setBoardLayout(layout);resetPage();resetDwell();
  }
  function viewportReady(){if(layoutRef.current==='central'&&!centralViewport(innerWidth,innerHeight)){setMessage('Слишком маленькое окно для четырёх крупных целей. Увеличьте окно или используйте ручной режим.');return false;}return true;}
  function enablePractice(){
    if(!camera.current.session||!practiceEligibleRef.current||calibratedRef.current||!['camera-paused','camera-ready'].includes(modeRef.current))return;
    if(!viewportReady())return;resetPage();resetDwell();setChoice(null);setShowPreview(false);setPracticeCount(0);setPracticeLast('');if('speechSynthesis' in window)speechSynthesis.cancel();updateMode('gaze-practice');
    setMessage('Только тренировка, без сообщений и озвучивания. Смотрите сначала на нейтральную полосу, затем на пронумерованную цель.');
  }
  function enableGaze(){
    if(!camera.current.session||!calibratedRef.current||!['camera-paused','camera-ready'].includes(modeRef.current))return;
    if(!viewportReady())return;resetPage();resetDwell();setChoice(null);setShowPreview(false);updateMode('gaze');setMessage('Посмотрите на нейтральную полосу, затем удерживайте взгляд на карточке '+(holdRef.current/1000).toLocaleString('ru-RU')+' с. '+(selectionModeRef.current==='direct'?'Фраза появится сразу, без подтверждения.':'Затем подтвердите выбор.'));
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
      if(now-lastResearch.current>350){hybrid.current.reset();if(now-lastResearch.current>650)setResearchFrame(null);}
      if(diagnosticCursor.current){
        if(!focused.current||visualExpired(diagnosticCursor.current,now))clearDiagnosticCursor();
        else setDiagnosticView({estimate:diagnosticCursor.current,age:visualAge(diagnosticCursor.current,now)});
      }
      if(now-lastDiagnosticUpdate.current>=200){
        lastDiagnosticUpdate.current=now;
        recorder.current.tick(now);const nextRecord=recorder.current.status(now);setRecordStatus(prev=>prev.active===nextRecord.active&&prev.count===nextRecord.count&&prev.elapsedMs===nextRecord.elapsedMs&&prev.reason===nextRecord.reason?prev:nextRecord);
        if(camera.current.session){
          const snap=monitor.current.snapshot(now);setDiagnostic(snap);setEyes(snap.signal==='stale'?null:eyesRef.current);setFrameStatsView(frameStats.current);updateCalProgress(now);
          if(setupSince.current&&!eyeReady.current&&now-setupSince.current>20000){setupSince.current=0;setEyeSetup(false);setMessage('Настройка не завершена. Проверьте видимость обоих глаз, положение и свет; нажмите настройку повторно.');}
          setPhaseElapsed(Math.max(0,Math.floor((now-phaseSince.current)/1000)));
          log({kind:'signal',signal:snap.signal,fps:snap.fps,valid:snap.valid,total:snap.total},now);
        }
      }
      if(modeRef.current==='calibrating'&&calibration.current&&now-calibration.current.started>TARGET_TIMEOUT){
        const c=calibration.current;c.failure=c.timeoutMessage();finishCalibration(c,'failed',now);
      }
    },80);
    const move=(e:PointerEvent)=>{if(modeRef.current==='mouse')mousePoint.current={x:e.clientX,y:e.clientY};};
    const leave=()=>{mousePoint.current=null;};
    const hidden=()=>{if(document.hidden){stop('Вкладка скрыта — камера выключена.');endRecording('hidden');}};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();stop('Остановлено клавишей Escape.');}};
    const resize=()=>{recordSettings();if(camera.current.session&&modeRef.current!=='starting'){if(experimentRef.current){camera.current.session.setExperiment?.(true);setResearchState('collecting');}invalidate();pause('Размер окна изменился. Нужна повторная калибровка.');}else resetDwell();};
    const blur=()=>{focused.current=false;clearDiagnosticCursor();setCursor(null);setResearchFrame(null);if(['mouse','gaze','gaze-practice','calibrating'].includes(modeRef.current))pause('Окно потеряло фокус. Выбор приостановлен.');};
    const focus=()=>{focused.current=true;};
    window.addEventListener('pointermove',move);document.documentElement.addEventListener('pointerleave',leave);
    window.addEventListener('keydown',key);window.addEventListener('resize',resize);window.addEventListener('blur',blur);window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',hidden);
    return ()=>{clearInterval(interval);camera.current.stop();window.removeEventListener('pointermove',move);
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
  return {boardLayout,boardPage,changeLayout,mode,cameraOn,gazeActive,practiceActive,trackerId,switchTracker,startCamera,starting,startEyeSetup,eyeSetup,eyeReady,startCalibration,togglePreview,showPreview,calibrated,enableGaze,practiceEligible,enablePractice,pause,mouseMode,stop,selectionMode,changeSelectionMode,hold,holdRef,setHold,resetDwell,calProfile,calProfileRef,setCalProfile,calibratedRef,practiceEligibleRef,camera,setResearchState,invalidate,setMessage,recordSettings,message,tracking,phaseError,startupPhase,phaseElapsed,modeRef,recordStatus,beginRecording,endRecording,downloadRecording,clearRecording,smoothProfile,changeSmooth,showRaw,changeRaw,diagnostic,eyes,frameStatsView,provider,experiment,changeExperiment,showResearch,toggleResearch,researchState,researchSignal,researchMetrics,accuracy,dwell,practiceCount,practiceLast,pending,activate,request,setVoiceMessage,setRequest,autoVoiceRef,setAutoVoice,autoVoice,voiceMessage,step,calProgress,haloPhase,haloProgress,diagnosticView,focused,researchFrame,cursor};
}
