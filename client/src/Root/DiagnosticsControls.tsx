import type {SmoothProfile} from '../gaze/smoothing';
import {isCameraSelection} from './selection';
import type {useGazeController} from './useGazeController';
export default function DiagnosticsControls({modeRef,pause,recordStatus,beginRecording,endRecording,downloadRecording,clearRecording,smoothProfile,changeSmooth,showRaw,changeRaw}:Pick<ReturnType<typeof useGazeController>,'modeRef'|'pause'|'recordStatus'|'beginRecording'|'endRecording'|'downloadRecording'|'clearRecording'|'smoothProfile'|'changeSmooth'|'showRaw'|'changeRaw'>){return <>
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
</>;}
