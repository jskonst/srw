import type { Point } from '../gaze/dwell';

type Tracker = {
  params: { faceMeshSolutionPath: string; camConstraints: MediaStreamConstraints; showVideo: boolean;
    showVideoPreview: boolean; showFaceOverlay: boolean; showFaceFeedbackBox: boolean; showGazeDot: boolean };
  saveDataAcrossSessions(value: boolean): Tracker;
  applyKalmanFilter(value: boolean): Tracker;
  setGazeListener(listener: (point: Point | null) => void): Tracker;
  removeMouseEventListeners(): Tracker;
  clearGazeListener(): Tracker;
  getRegression(): Array<{init():void}>;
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
export class CameraSession {
  private tracker: Tracker | null = null;
  private cancelled = false;
  private observer: MutationObserver | null = null;
  private starting = true;
  async start(onSample:(point:Point|null)=>void) {
    try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      throw new Error('Для камеры нужен HTTPS или localhost и поддерживаемый браузер');
    this.tracker = await getTracker();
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
      if (!this.cancelled) onSample(p && Number.isFinite(p.x) && Number.isFinite(p.y) ? {x:p.x,y:p.y}:null);
      else stopStream();
    });
    this.observer = new MutationObserver(()=>{ t.removeMouseEventListeners(); if(this.cancelled)stopStream(); });
    this.observer.observe(document.body,{childList:true,subtree:true});
    try {
      await t.begin();
      if (this.cancelled) { this.release(); return false; }
      t.removeMouseEventListeners();
      return true;
    } catch (e) {
      this.release();
      if (this.cancelled) return false;
      throw e;
    }
    } finally { this.starting=false; this.observer?.disconnect(); this.observer=null; }
  }
  record(point:Point) {
    if (!this.cancelled) this.tracker?.recordScreenPosition(point.x,point.y,'click');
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
