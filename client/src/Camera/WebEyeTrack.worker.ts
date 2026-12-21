import * as tf from '@tensorflow/tfjs';
import {eyeDebugRounded} from '../gaze/eyeOpening';
import WebEyeTrack from '../vendor/webeyetrack/WebEyeTrack';
type Request={type:'eye-setup'}|{type:'init';assetBase:string}|{type:'frame';id:number;frame:ImageData;timestamp:number};
let tracker:WebEyeTrack|null=null;
let busy=false;
let setupPending=false;
let phase='worker';
let consecutiveErrors=0;
function classifyFailure(error:unknown,initial=false){
 const message=error instanceof Error?error.message:String(error);
 return /webgl|glctx|activetexture|offscreen|context lost|canvas/i.test(message)?'graphics-context':
   /fetch|network|http|404|failed to load|download/i.test(message)?'asset-fetch':
   /wasm|webassembly|instantiate/i.test(message)?'wasm-runtime':
   initial?(phase==='worker'?'unsupported':'model-load'):'frame';
}
self.onmessage=async({data}:MessageEvent<Request>)=>{
 if(data.type==='init'){
  try{
   const base=new URL(data.assetBase);
   if(base.origin!==self.location.origin)throw new Error('Модели должны находиться на том же origin');
   if(typeof OffscreenCanvas==='undefined')throw new Error('OffscreenCanvas unavailable');
   await tf.setBackend('cpu');await tf.ready();
   tracker=new WebEyeTrack(base.href);
   await tracker.initialize(value=>{phase=value;self.postMessage({type:'phase',phase:value});});
   self.postMessage({type:'ready'});
  }catch(e){
   // Do not export exception strings, URLs or stacks.
   self.postMessage({type:'error',phase,code:classifyFailure(e,true)});
 }
 }else if(data.type==='eye-setup'){if(busy)setupPending=true;else tracker?.beginEyeSetup();}
 else if(data.type==='frame'&&tracker&&!busy){
  busy=true;
  try{
   const result=await tracker.step(data.frame,data.timestamp);
   consecutiveErrors=0;
   const p=result.normPog;
   const point=result.gazeState==='open'&&result.facialLandmarks.length>0&&p.length===2&&p.every(Number.isFinite)?{x:p[0],y:p[1]}:null;
   // Only coordinates, coarse eye opening scalars and timings leave the worker. Frames and eye crops
   // remain ephemeral; do not log, serialize, persist or return landmarks.
   const signal=point?'estimate':result.facialLandmarks.length===0?'no-face':result.eyeDebug.status==='waiting'||result.eyeDebug.status==='collecting'||result.eyeDebug.status==='open'?'eye-setup':result.eyeDebug.status==='unknown'?'eyes-unknown':result.gazeState==='closed'?'eyes-closed':'no-estimate';
   self.postMessage({type:'point',id:data.id,point,signal,eyes:eyeDebugRounded(result.eyeDebug),timing:{detectorMs:Math.round(result.durations.faceLandmarker),preprocessMs:Math.round(result.durations.prepareInput),cnnMs:Math.round(result.durations.blazeGaze),totalMs:Math.round(result.durations.total)}});
  }catch(e){
   const code=classifyFailure(e);
   consecutiveErrors++;
   self.postMessage({type:'point',id:data.id,point:null,signal:'processing-error',code});
   // A persistently failing detector is not usable. Stop the camera task
   // instead of displaying a permanent misleading 'ready' indicator.
   if(consecutiveErrors>=3)self.postMessage({type:'error',phase:'tracking',code});
 }
  finally{busy=false;if(setupPending){setupPending=false;tracker?.beginEyeSetup();}}
 }
};
