import CentralArena from './CentralArena';
import type {BoardLayout} from './centralLayout';
import DiagnosticsControls from './DiagnosticsControls';
import CommunicationBoard from './CommunicationBoard';
import CalibrationOverlay from './CalibrationOverlay';
import CameraPreview from '../Camera/CameraPreview';
import {phaseText,type EngineId} from '../Camera/session';
import {signalText} from '../gaze/diagnostic';
import {type CalibrationProfile} from '../gaze/calibration';
import {visualDirection} from '../gaze/visualEstimate';
import {isCameraSelection,type SelectionMode} from './selection';
import {ResearchReport,researchText} from './ResearchReport';
import {useGazeController} from './useGazeController';
export default function Root(){
 const {boardLayout,boardPage,changeLayout,mode,cameraOn,gazeActive,practiceActive,trackerId,switchTracker,startCamera,starting,startEyeSetup,eyeSetup,eyeReady,startCalibration,togglePreview,showPreview,calibrated,enableGaze,practiceEligible,enablePractice,pause,mouseMode,stop,selectionMode,changeSelectionMode,hold,holdRef,setHold,resetDwell,calProfile,calProfileRef,setCalProfile,calibratedRef,practiceEligibleRef,camera,setResearchState,invalidate,setMessage,recordSettings,message,tracking,phaseError,startupPhase,phaseElapsed,modeRef,recordStatus,beginRecording,endRecording,downloadRecording,clearRecording,smoothProfile,changeSmooth,showRaw,changeRaw,diagnostic,eyes,frameStatsView,provider,experiment,changeExperiment,showResearch,toggleResearch,researchState,researchSignal,researchMetrics,accuracy,dwell,practiceCount,practiceLast,pending,activate,request,setVoiceMessage,setRequest,autoVoiceRef,setAutoVoice,autoVoice,voiceMessage,step,calProgress,haloPhase,haloProgress,diagnosticView,focused,researchFrame,cursor}=useGazeController();
  const centralActive=isCameraSelection(mode)&&boardLayout==='central';
  return <main className={'shell'+(isCameraSelection(mode)?' camera-selecting':'')}>
    {centralActive?<CentralArena boardPage={boardPage} practiceActive={practiceActive} pending={pending} dwell={dwell} activate={activate} request={request} tracking={tracking} diagnostic={diagnostic} practiceCount={practiceCount} practiceLast={practiceLast} stop={stop} pause={pause} selectionMode={selectionMode} recordStatus={recordStatus}/>:<div inert={mode==='calibrating'}>
    <header className="header"><div><p className="eyebrow">SRW · ВЗГЛЯД</p><h1>Доска общения</h1></div>
      <span className={'indicator '+(gazeActive?'on':'')}>{mode==='mouse'?'Тренировка':practiceActive?'Тренировка взгляда':mode==='gaze'?'Взгляд активен':cameraOn?'Камера / настройка':'Ручной режим'}</span>
    </header>
    <div className="toolbar" aria-label="Управление">
      <label className="hold">Движок <select aria-label="Движок взгляда" value={trackerId} onChange={e=>switchTracker(e.target.value as EngineId)}>
        <option value="webgazer">WebGazer (альтернативный)</option><option value="webeyetrack">WebEyeTrack (рекомендуемый, экспериментальный)</option>
      </select></label>
      {!cameraOn && <button className="primary" onClick={startCamera} disabled={starting}>Включить камеру</button>}
      {cameraOn && mode!=='starting' && trackerId==='webeyetrack'&&mode!=='calibrating'&&<button className={!eyeReady.current?'primary':undefined} onClick={startEyeSetup}>{eyeSetup?'Повторить настройку глаз':'Настроить открытие глаз'}</button>}
      {cameraOn && mode!=='starting' && <button className={!calibrated&&!practiceEligible&&(trackerId==='webgazer'||eyeReady.current)?'primary':undefined} onClick={startCalibration} disabled={mode==='calibrating'||(trackerId==='webeyetrack'&&!eyeReady.current)}>Калибровка</button>}
      {cameraOn&&<button aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>}
      {cameraOn && calibrated && !isCameraSelection(mode) && mode!=='calibrating' && <button className="primary" onClick={enableGaze}>Включить взгляд</button>}
      {cameraOn&&practiceEligible&&!calibrated&&!gazeActive&&mode!=='starting'&&mode!=='calibrating'&&<button className="practice-start" onClick={enablePractice}>Тренировка взглядом (без сообщений)</button>}
      {gazeActive && <button onClick={()=>pause()}>Пауза</button>}
      <button onClick={mouseMode} disabled={cameraOn||mode==='mouse'||starting}>Тренировка мышью</button>
      {cameraOn && <button className="stop" onClick={()=>stop()}>Выключить камеру (Esc)</button>}
      {mode==='mouse' && <button onClick={()=>stop()}>Выйти из тренировки (Esc)</button>}
      <label className="hold">Карточки <select aria-label="Расположение карточек" value={boardLayout} onChange={e=>changeLayout(e.target.value as BoardLayout)}><option value="central">4 в центре</option><option value="classic">Все карточки</option></select></label>
      <label className="hold selection-mode">Выбор <select aria-label="Режим выбора" value={selectionMode} onChange={e=>changeSelectionMode(e.target.value as SelectionMode)}>
        <option value="confirm">С подтверждением</option><option value="direct">Сразу, без подтверждения</option>
      </select></label>
      <label className="hold">Удержание <select aria-label="Время удержания" value={hold} onChange={e=>{const value=Number(e.target.value);holdRef.current=value;setHold(value);resetDwell();}}>
        <option value={1000}>1 с</option><option value={1500}>1,5 с</option><option value={2000}>2 с</option><option value={3000}>3 с</option>
      </select></label>
    </div>
    {cameraOn&&mode!=='starting'&&!isCameraSelection(mode)&&<div className="cal-profile"><label htmlFor="cal-profile">Режим калибровки </label><select id="cal-profile" value={calProfile} disabled={mode==='calibrating'} onChange={e=>{const profile=e.target.value as CalibrationProfile;calProfileRef.current=profile;setCalProfile(profile);if(calibratedRef.current||practiceEligibleRef.current){camera.current.session?.cancelExperiment?.();setResearchState('collecting');invalidate();resetDwell();setMessage('Режим изменён. Пройдите калибровку заново.');}recordSettings();}}>
      <option value="quick">Быстрая (обычная)</option><option value="precise">Точная (медленнее)</option>
    </select><small>{calProfile==='precise'?'1,5 с на перевод взгляда + 2 с сбора; 13 точек. У WebGazer дополнительно 5 образцов перед сбором. При нестабильных измерениях возможен повтор.':'0,8 с на перевод взгляда + 1,1 с сбора; 13 точек.'}</small></div>}
    {cameraOn&&calibrated&&!gazeActive&&<p className="selection-guide">После проверки 4/4 нажмите «Включить взгляд»: нейтральная полоса → удержание карточки → нейтральная полоса для нового выбора. {selectionMode==='direct'?'Без повторного подтверждения.':'С подтверждением.'}</p>}
    {mode==='manual'&&<p className="selection-guide">1. Включите камеру → 2. Настройте глаза (WebEyeTrack) → 3. Смотрите на точки → 4. Включите взгляд после проверки 4/4. Без подтверждения по умолчанию. Камера нужна только для управления взглядом.</p>}
    <p className="status" role="status">{message}{isCameraSelection(mode)&&!tracking?' · Нет сигнала, выбор остановлен.':''}</p>
    {(cameraOn||phaseError)&&<div className="startup-status"><strong>Этап: {phaseText[startupPhase]}{mode==='starting'?' · '+phaseElapsed+' с':''}</strong>{phaseError&&<span>Ошибка: {phaseError}</span>}</div>}
    <DiagnosticsControls modeRef={modeRef} pause={pause} recordStatus={recordStatus} beginRecording={beginRecording} endRecording={endRecording} downloadRecording={downloadRecording} clearRecording={clearRecording} smoothProfile={smoothProfile} changeSmooth={changeSmooth} showRaw={showRaw} changeRaw={changeRaw}/>
    {cameraOn&&<div className="signal-status"  data-signal={diagnostic.signal}><strong>{signalText(diagnostic.signal)}</strong><span>Измерения: {diagnostic.fps}/с · в экране {diagnostic.valid}/{diagnostic.total} · {calibrated?'калибровано':practiceActive?'только тренировка, сообщения отключены':'сырая оценка, выбор отключён'}</span></div>}
    {cameraOn&&trackerId==='webeyetrack'&&mode!=='starting'&&!isCameraSelection(mode)&&<div className="signal-status" data-eye-status={eyes?.status??'unknown'}><strong>{eyeReady.current?'Открытие глаз настроено':eyeSetup?'Настройка глаз: '+(eyes?.count??0)+'/16':'Нужна настройка открытия глаз'}</strong><span>Левый: {eyes?.left?.toFixed(3)??'—'} / порог {eyes?.leftThreshold?.toFixed(3)??'—'} · правый: {eyes?.right?.toFixed(3)??'—'} / порог {eyes?.rightThreshold?.toFixed(3)??'—'} · закрытие (оценка): {eyes?.leftBlink?.toFixed(2)??'—'} / {eyes?.rightBlink?.toFixed(2)??'—'}</span>{frameStatsView?.timing&&<span>Последний кадр: {Math.round(frameStatsView.latency??0)} мс · лицо {frameStatsView.timing.detectorMs} · подготовка {frameStatsView.timing.preprocessMs} · CNN {frameStatsView.timing.cnnMs} мс (кадры старше 650 мс отклоняются)</span>}</div>}
    {cameraOn&&provider&&!isCameraSelection(mode)&&<div className="signal-status" data-provider={provider.backend}><strong>CNN: {provider.backend.toUpperCase()}{provider.simd?' SIMD':''} · {provider.threads} поток</strong><span>Проверочный запуск {provider.warmupMs} мс{provider.fallback?' · резервный CPU ('+provider.fallback+')':''}</span></div>}
    {cameraOn&&trackerId==='webeyetrack'&&mode!=='starting'&&!isCameraSelection(mode)&&<section className="research-report">
      <label><input type="checkbox" checked={experiment} onChange={e=>changeExperiment(e.target.checked)}/> Эксперимент: два глаза (только диагностика)</label>
      {experiment&&<><label><input type="checkbox" checked={showResearch} onChange={toggleResearch} aria-label="Показать оценки Л / П / Σ"/> Показать оценки Л / П / Σ / Δ</label><small>{researchText[researchState]}. {researchSignal}. Л — левый глаз, П — правый, Σ — объединение, Δ — CNN + движение глаз. Не управляют карточками.</small></>}
    </section>}
    {experiment&&!isCameraSelection(mode)&&researchMetrics.length>0&&<ResearchReport metrics={researchMetrics}/>}
    {accuracy&&!isCameraSelection(mode)&&<p className="accuracy" role="status">{trackerId==='webgazer'?'WebGazer':'WebEyeTrack'}: {accuracy}</p>}
    <CommunicationBoard gazeActive={gazeActive} dwell={dwell} practiceActive={practiceActive} practiceCount={practiceCount} practiceLast={practiceLast} pause={pause} pending={pending} activate={activate} selectionMode={selectionMode} request={request} setVoiceMessage={setVoiceMessage} setRequest={setRequest} autoVoiceRef={autoVoiceRef} setAutoVoice={setAutoVoice} autoVoice={autoVoice} voiceMessage={voiceMessage}/>
    <footer>Исследовательский прототип. Не является медицинским устройством, вызовом помощи или единственным способом общения. Сообщения остаются на этом экране. Кадры и калибровка не отправляются на сервер. <a href="./licenses/index.html">Исходники и лицензии</a>.</footer>
    </div>}
    {cameraOn&&showPreview&&mode!=='calibrating'&&<CameraPreview session={camera.current.session} onHide={()=>togglePreview(false)}/>}
    <CalibrationOverlay mode={mode} showPreview={showPreview} step={step} togglePreview={togglePreview} startCalibration={startCalibration} experiment={experiment} toggleResearch={toggleResearch} showResearch={showResearch} recordStatus={recordStatus} endRecording={endRecording} stop={stop} calProfile={calProfile} trackerId={trackerId} diagnostic={diagnostic} researchState={researchState} researchSignal={researchSignal} eyes={eyes} calProgress={calProgress} haloPhase={haloPhase} haloProgress={haloProgress} camera={camera}/>
    {diagnosticView&&cameraOn&&focused.current&&(()=>{
      const {estimate,age}=diagnosticView;const direction=visualDirection(estimate.point,innerWidth,innerHeight);
      const label=(estimate.stale?'Устаревшая оценка':'Оценка вне экрана')+' · '+age+' мс · только отладка';
      return direction?<div className={'visual-offscreen '+(estimate.stale?'stale':'')} aria-hidden="true">{direction}<br/>{label}</div>:
       <><span className="cursor diagnostic-cursor" style={{left:estimate.point.x,top:estimate.point.y}} aria-hidden="true"/><div className="visual-offscreen stale" aria-hidden="true">{label}</div></>;
    })()}
    {experiment&&showResearch&&cameraOn&&focused.current&&researchFrame?.estimate&&(['left','right','fused','hybrid'] as const).map(method=>{
      const p=researchFrame.estimate?.[method];if(!p||p.x<0||p.y<0||p.x>=1||p.y>=1)return null;
      return <span key={method} className={'research-cursor '+method} style={{left:p.x*innerWidth,top:p.y*innerHeight}} aria-hidden="true">{method==='left'?'Л':method==='right'?'П':method==='fused'?'Σ':'Δ'}</span>;
    })}
    {cursor&&(gazeActive||cameraOn)&&<span className={'cursor '+(cameraOn&&!isCameraSelection(mode)?'raw-cursor':'')} style={{left:cursor.x,top:cursor.y}} aria-hidden="true"/>}
  </main>;
}
