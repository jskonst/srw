import type { Point } from '../gaze/dwell';
import {cameraError,EngineError,type GazeSession,type Signal,type EnginePhase,type ErrorCode} from './session';

type Tracker = {
  params: { faceMeshSolutionPath: string; camConstraints: MediaStreamConstraints; showVideo: boolean;
    showVideoPreview: boolean; showFaceOverlay: boolean; showFaceFeedbackBox: boolean; showGazeDot: boolean };
  saveDataAcrossSessions(value: boolean): Tracker;
  applyKalmanFilter(value: boolean): Tracker;
  setGazeListener(listener: (point: Point | null) => void): Tracker;
  removeMouseEventListeners(): Tracker;
  clearGazeListener(): Tracker;
  getRegression(): Array<{init():void;getData?():unknown[]}>;
  begin(onFail?: () => void): Promise<unknown>;
  pause(): Tracker;
  end(): Tracker;
  recordScreenPosition(x:number, y:number, type:'click'): Tracker;
};
declare global { interface Window { webgazer?: Tracker | { default: Tracker }; } }
const vendor = new URL('./vendor/webgazer/', document.baseURI);
function getTracker(): Promise<Tracker> {
  // Each camera run receives a fresh WebGazer closure. A late asynchronous
  // frame in a stopped singleton cannot attach to a later session callback.
  return new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = new URL('webgazer.js', vendor).href;
    script.onload = () => {
      const library = window.webgazer;
      const tracker = library && ('default' in library ? library.default : library);
      script.remove();
      if (tracker?.begin) resolve(tracker);
      else reject(new Error('WebGazer недоступен'));
    };
    script.onerror = () => { script.remove(); reject(new Error('Не удалось загрузить модель')); };
    document.head.appendChild(script);
  });
}
function stopStream() {
  const video=document.getElementById('webgazerVideoFeed') as HTMLVideoElement | null;
  const stream=video?.srcObject;
  if (stream instanceof MediaStream) stream.getTracks().forEach(track=>track.stop());
}

// One WebGazer singleton; never allow overlapping permission/start requests.
export class CameraSession implements GazeSession {
  readonly rawTraining=true;
  // WebGazer 3.5.3 RidgeReg keeps only its last 50 click samples.
  // At most 5 per target * 9 targets keeps all parts of the screen represented.
  readonly calibrationRecordLimit=5;
  private tracker: Tracker | null = null;
  private cancelled = false;
  private observer: MutationObserver | null = null;
  private starting = true;
  async start(onSample:(point:Point|null,signal?:Signal)=>void,_onFailure?:(message:string,code?:ErrorCode)=>void,onPhase?:(phase:EnginePhase)=>void) {
    try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      throw new Error('Для камеры нужен HTTPS или localhost и поддерживаемый браузер');
    onPhase?.('script');
    try{this.tracker = await getTracker();}catch{throw new EngineError('script','model-load','Не удалось загрузить локальный WebGazer. Обновите страницу.');}
    if (this.cancelled) return false;
    const t=this.tracker;
    t.saveDataAcrossSessions(false);
    t.applyKalmanFilter(false);
    t.params.faceMeshSolutionPath = new URL('mediapipe/face_mesh',vendor).href;
    t.params.camConstraints = {video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false};
    Object.assign(t.params,{showVideo:false,showVideoPreview:false,showFaceOverlay:false,showFaceFeedbackBox:false,showGazeDot:false});
    t.getRegression().forEach(reg=>reg.init());
    if (this.cancelled) return false;
    t.setGazeListener(p=>{
      t.removeMouseEventListeners();
      if (!this.cancelled) {
        const valid=p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
        onSample(valid?{x:p.x,y:p.y}:null,valid?'estimate':'no-estimate');
      }
      else stopStream();
    });
    this.observer = new MutationObserver(()=>{ t.removeMouseEventListeners(); if(this.cancelled)stopStream(); });
    this.observer.observe(document.body,{childList:true,subtree:true});
    try {
      onPhase?.('camera-and-model');
      await t.begin();
      if (this.cancelled) { this.release(); return false; }
      t.removeMouseEventListeners();
      onPhase?.('ready');
      return true;
    } catch (e) {
      this.release();
      if (this.cancelled) return false;
      const code=cameraError(e);
      throw new EngineError('camera-and-model',code==='unknown'?'model-load':code,code==='permission-denied'?'Нет разрешения на камеру. Проверьте значок камеры в браузере.':code==='camera-busy'?'Камера занята другим приложением.':code==='camera-not-found'?'Веб-камера не найдена.':code==='graphics-context'?'Браузер не создал графический контекст. Проверьте аппаратное ускорение/WebGL или попробуйте другой браузер.':'WebGazer не смог запустить камеру или модель; обновите страницу или смените движок.');
    }
    } finally { this.starting=false; this.observer?.disconnect(); this.observer=null; }
  }
  record(point:Point):boolean {
    if(this.cancelled||!this.tracker)return false;
    const reg=this.tracker.getRegression()[0];
    const before=reg?.getData?.().length;
    this.tracker.recordScreenPosition(point.x,point.y,'click');
    const after=reg?.getData?.().length;
    // Success is measured, not inferred from a missing/uncalibrated prediction.
    return before!==undefined&&after!==undefined&&after>before;
  }
  getStream(){
    const video=document.getElementById('webgazerVideoFeed') as HTMLVideoElement|null;
    return video?.srcObject instanceof MediaStream?video.srcObject:null;
  }
  async clear() { this.tracker?.getRegression().forEach(reg=>reg.init()); }
  stop() {
    this.cancelled=true;
    // If consent is still pending, stop the stream as soon as the library attaches it.
    if (this.starting && !this.observer) {
      this.observer = new MutationObserver(()=>{ stopStream(); });
      this.observer.observe(document.body,{childList:true,subtree:true});
    }
    this.release();
  }
  private release() {
    const t=this.tracker;
    if (!t) return;
    t.clearGazeListener(); t.removeMouseEventListeners(); t.pause();
    t.getRegression().forEach(reg=>reg.init());
    stopStream();
    try { t.end(); } catch { /* start may not have created its elements yet */ }
    stopStream();
    document.getElementById('webgazerVideoContainer')?.remove();
    document.getElementById('webgazerGazeDot')?.remove();
  }
}
