import CameraPreview from '../Camera/CameraPreview';
import {TARGETS,TRAIN,CALIBRATION_PROFILES} from '../gaze/calibration';
import {signalText} from '../gaze/diagnostic';
import {researchText} from './ResearchReport';
import type {useGazeController} from './useGazeController';
export default function CalibrationOverlay({mode,showPreview,step,togglePreview,startCalibration,experiment,toggleResearch,showResearch,recordStatus,endRecording,stop,calProfile,trackerId,diagnostic,researchState,researchSignal,eyes,calProgress,haloPhase,haloProgress,camera}:Pick<ReturnType<typeof useGazeController>,'mode'|'showPreview'|'step'|'togglePreview'|'startCalibration'|'experiment'|'toggleResearch'|'showResearch'|'recordStatus'|'endRecording'|'stop'|'calProfile'|'trackerId'|'diagnostic'|'researchState'|'researchSignal'|'eyes'|'calProgress'|'haloPhase'|'haloProgress'|'camera'>){return <>
    {mode==='calibrating'&&<div className={'calibration '+(showPreview?(TARGETS[step][0]>.65?'preview-left':'preview-right'):'')} role="dialog" aria-modal="true" aria-label="Калибровка взгляда">
      <div className="calibration-actions">
       <button className="calibration-action" aria-pressed={showPreview} onClick={()=>togglePreview(!showPreview)}>{showPreview?'Скрыть камеру':'Показать камеру'}</button>
       <button className="calibration-action" onClick={startCalibration}>Начать заново</button>
       {experiment&&<button className="calibration-action" onClick={toggleResearch}>{showResearch?'Скрыть Л/П/Σ/Δ':'Показать Л/П/Σ/Δ'}</button>}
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
      {showPreview&&<CameraPreview session={camera.current.session} side={TARGETS[step][0]>.65?'left':'right'} onHide={()=>togglePreview(false)}/>}
    </div>}
</>;}
