import type {ResearchEstimate,ResearchState,ResearchComparison} from './binocular';
import type {CalibrationProfile} from './calibration';
import type {EyeDebug} from './eyeOpening';
import type {Point} from './dwell';
import type {EngineId,Signal,EnginePhase,ErrorCode,FrameTiming,ModelProvider} from '../Camera/session';
import type {SmoothProfile} from './smoothing';
export type RecordMode='manual'|'mouse'|'starting'|'camera-ready'|'calibrating'|'camera-paused'|'gaze'|'gaze-practice';
export const RECORD_DURATION_MS=180000;
export const RECORD_LIMIT=8000;
export type Capabilities={browser:string;secure:boolean;mediaDevices:boolean;worker:boolean;wasm:boolean;offscreenCanvas:boolean;webgl2Api:boolean};
export function browserCapabilities():Capabilities{
 const ua=navigator.userAgent;
 const brands:[string,RegExp][]=[['Edge',/Edg\/(\d+)/],['Firefox',/Firefox\/(\d+)/],['Chrome',/Chrome\/(\d+)/],['Safari',/Version\/(\d+).*Safari/]];
 const brand=brands.find(([,pattern])=>pattern.test(ua));
 return {browser:brand?brand[0]+' '+(ua.match(brand[1])?.[1]??''):'other',
  secure:window.isSecureContext,mediaDevices:!!navigator.mediaDevices?.getUserMedia,
  worker:typeof Worker!=='undefined',wasm:typeof WebAssembly!=='undefined',
  offscreenCanvas:typeof OffscreenCanvas!=='undefined',webgl2Api:typeof WebGL2RenderingContext!=='undefined'};
}
// Normalized, rounded coordinates only. These still constitute personal gaze data.
export function normalized(p:Point|null,width:number,height:number):Point|null{
 if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null;
 const x=p.x/width,y=p.y/height;
 if(Math.abs(x)>4||Math.abs(y)>4)return null;
 return {x:Math.round(x*10000)/10000,y:Math.round(y*10000)/10000};
}
type EventBase={engine:EngineId;mode:RecordMode};
export type DiagnosticEvent=
 |(EventBase&{kind:'sample';signal:Signal;raw:Point|null;filtered:Point|null;intervalMs:number|null;target:number|null;targetSamples:number;targetRecords:number;latencyMs?:number;errorCode?:ErrorCode;eyes?:EyeDebug;timing?:FrameTiming;research?:{state:ResearchState;estimate:ResearchEstimate|null;leftWeight?:number;disagreementLimit?:number}})
 |(EventBase&{kind:'provider';provider:ModelProvider})
 |(EventBase&{kind:'state';phase?:EnginePhase;errorCode?:ErrorCode;previous?:RecordMode})
 |(EventBase&{kind:'switch';to:EngineId})
 |(EventBase&{kind:'target';index:number;target:Point;recorded:number;samples:number})
 |(EventBase&{kind:'calibration-frame';run:number;index:number;window:number;collected:boolean;frameId:number|null;result:'waiting'|'next'|'passed'|'failed'})
 |(EventBase&{kind:'target-quality';index:number;run?:number;window?:number;count:number;spreadPx:number;spreadPct:number;attempts:number;accepted:boolean})
 |(EventBase&{kind:'research-validation';comparison:ResearchComparison})
 |(EventBase&{kind:'validation';index:number;medianPx:number|null;within18Pct:number;count:number;pass:boolean})
 |(EventBase&{kind:'signal';signal:Signal;fps:number;valid:number;total:number})
 |(EventBase&{kind:'settings';smoothing:SmoothProfile;showRaw:boolean;calibrationProfile?:CalibrationProfile;binocularExperiment?:boolean;selectionMode?:'confirm'|'direct';width:number;height:number});
type Row=DiagnosticEvent&{tMs:number};
export type RecordingStatus={active:boolean;count:number;elapsedMs:number;reason:'manual'|'duration-limit'|'record-limit'|'hidden'|null};
export class GazeRecorder {
 private began:number|null=null;
 private end:number|null=null;
 private reason:RecordingStatus['reason']=null;
 private rows:Row[]=[];
 private capabilities:Capabilities|null=null;
 constructor(private maxDuration=RECORD_DURATION_MS,private maxRecords=RECORD_LIMIT){}
 start(now:number,capabilities:Capabilities){
  if(this.began!==null)return false;
  this.began=now;this.end=null;this.reason=null;this.rows=[];this.capabilities=capabilities;return true;
 }
 get active(){return this.began!==null&&this.end===null;}
 add(now:number,event:DiagnosticEvent){
  this.tick(now);
  if(!this.active||this.began===null)return;
  // No absolute clock, speech/card values, image/audio bytes, device labels or UA strings.
  const relative=Math.max(0,Math.round(now-this.began));
  const last=this.rows[this.rows.length-1]?.tMs??0;
  this.rows.push({...event,tMs:Math.max(last,relative)});
  if(this.rows.length>=this.maxRecords)this.stop(now,'record-limit');
 }
 tick(now:number){
  if(this.active&&this.began!==null&&now-this.began>=this.maxDuration)this.stop(this.began+this.maxDuration,'duration-limit');
 }
 stop(now:number,reason:NonNullable<RecordingStatus['reason']>='manual'){
  if(this.active&&this.began!==null){this.end=Math.min(this.began+this.maxDuration,Math.max(this.began,now));this.reason=reason;}
 }
 status(now:number):RecordingStatus{
  this.tick(now);
  return {active:this.active,count:this.rows.length,elapsedMs:this.began===null?0:Math.min(this.maxDuration,Math.max(0,Math.round((this.end??now)-this.began))),reason:this.reason};
 }
 clear(){this.began=null;this.end=null;this.reason=null;this.rows=[];this.capabilities=null;}
 serialize(now:number):string|null{
  this.tick(now);if(this.began===null||this.active)return null;
  return JSON.stringify({schema:'srw-gaze-diagnostic-v1',privacy:'Personal gaze coordinates; local recording only. No audio, video, text or face landmarks; optional eye opening ratios and blink scores.',
   capabilities:this.capabilities,limits:{durationMs:this.maxDuration,records:this.maxRecords},status:this.status(now),events:this.rows},null,2);
 }
}
