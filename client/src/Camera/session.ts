import type {ResearchFrame} from '../gaze/binocular';
import type {EyeDebug} from '../gaze/eyeOpening';
import type { Point } from '../gaze/dwell';
export type EngineId='webgazer'|'webeyetrack';
export type Signal='estimate'|'no-estimate'|'no-face'|'eyes-closed'|'eyes-unknown'|'eye-setup'|'stale'|'processing-error'|'out-of-screen'|'waiting';
export type EnginePhase='idle'|'script'|'worker'|'backend'|'wasm'|'cnn'|'warmup'|'camera-permission'|'camera-and-model'|'video'|'ready'|'tracking'|'stopped';
export type ErrorCode='permission-denied'|'camera-not-found'|'camera-busy'|'unsupported'|'model-load'|'asset-fetch'|'graphics-context'|'wasm-runtime'|'timeout'|'video-play'|'worker'|'frame'|'stream-ended'|'unknown';
export class EngineError extends Error {
  constructor(readonly phase:EnginePhase,readonly code:ErrorCode,message:string){super(message);}
}
export function cameraError(error:unknown):ErrorCode {
  const name=error instanceof Error?error.name:'';
  if(name==='NotAllowedError'||name==='PermissionDeniedError'||name==='SecurityError')return 'permission-denied';
  if(name==='NotFoundError'||name==='DevicesNotFoundError')return 'camera-not-found';
  if(name==='NotReadableError'||name==='TrackStartError')return 'camera-busy';
  const message=error instanceof Error?error.message:String(error);
  if(/webgl|glctx|activetexture|offscreen|context lost|canvas/i.test(message))return 'graphics-context';
  if(name==='NotSupportedError'||name==='TypeError')return 'unsupported';
  return 'unknown';
}
export const phaseText:Record<EnginePhase,string>={
 idle:'Ожидание запуска',script:'Загрузка WebGazer',worker:'Запуск Web Worker',backend:'Запуск движка CNN (WASM/CPU)',wasm:'Загрузка MediaPipe/WASM и модели лица',
 cnn:'Загрузка BlazeGaze CNN',warmup:'Проверка работы CNN', 'camera-permission':'Ожидание доступа к веб-камере',
 'camera-and-model':'Доступ к камере и загрузка модели WebGazer',video:'Запуск видеопотока',ready:'Камера и модель готовы',
 tracking:'Обработка кадров',stopped:'Камера выключена'
};
export type ModelProvider={backend:'wasm'|'cpu';simd:boolean;threads:number;warmupMs:number;fallback:'wasm-init'|'wasm-warmup'|null};
export type FrameTiming={backend?:'wasm'|'cpu';detectorMs:number;preprocessMs:number;cnnMs:number;totalMs:number};
export interface GazeSession {
  readonly rawTraining?:boolean;
  readonly calibrationRecordLimit?:number;
  start(onSample:(point:Point|null,signal?:Signal,latencyMs?:number,errorCode?:ErrorCode,eyes?:EyeDebug,timing?:FrameTiming,visualOnly?:Point,research?:ResearchFrame)=>void,onFailure?:(message:string,code?:ErrorCode)=>void,onPhase?:(phase:EnginePhase)=>void,onProvider?:(provider:ModelProvider)=>void):Promise<boolean>;
  beginEyeSetup?():void;
  setExperiment?(enabled:boolean):void;
  cancelExperiment?():void;
  record(point:Point):boolean|void;
  clear():Promise<void>;
  stop():void;
  getStream():MediaStream|null;
  completeTarget?(target:Point,samples:Point[],index:number,width:number,height:number,ids?:(number|null)[]):void;
}
