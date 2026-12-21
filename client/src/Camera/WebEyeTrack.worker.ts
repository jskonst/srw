import * as tf from '@tensorflow/tfjs';
import {setWasmPaths,setThreadsCount,getThreadsCount} from '@tensorflow/tfjs-backend-wasm';
import {eyeDebugRounded} from '../gaze/eyeOpening';
import {BinocularExperiment,bothEyeFeatures} from '../gaze/binocular';
import type {Point} from '../gaze/dwell';
import WebEyeTrack from '../vendor/webeyetrack/WebEyeTrack';
type Request={type:'bino-reset';enabled:boolean}|{type:'bino-train';index:number;ids:(number|null)[];target:Point;width:number;height:number}|{type:'eye-setup'}|{type:'init';assetBase:string;forceCpu?:boolean}|{type:'frame';id:number;frame:ImageData;timestamp:number};
let tracker:WebEyeTrack|null=null;
const binocular=new BinocularExperiment();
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
   phase='backend';self.postMessage({type:'phase',phase});
   let fallback:'wasm-init'|'wasm-warmup'|null=data.forceCpu?'wasm-init':null;
   if(data.forceCpu){
    // Fresh worker: never wait on a failed or hung Emscripten backend.
    await tf.setBackend('cpu');await tf.ready();
   }else{
    // GitHub Pages does not supply cross-origin isolation; single-thread
    // WASM SIMD is fast without SharedArrayBuffer or a second worker.
    setWasmPaths(new URL('tfjs-wasm/',base.href).href,true);
    setThreadsCount(1);
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT',false);
    // Emscripten can emit an unhandled worker error for a missing asset.
    // First fetch/validate the exact selected local binary; browser cache
    // normally satisfies the subsequent backend fetch.
    const simd=await tf.env().getAsync('WASM_HAS_SIMD_SUPPORT');
    const binary=new URL('tfjs-wasm/'+(simd?'tfjs-backend-wasm-simd.wasm':'tfjs-backend-wasm.wasm'),base.href);
    const response=await fetch(binary,{signal:AbortSignal.timeout(10000)});
    if(!response.ok||!WebAssembly.validate(await response.arrayBuffer()))throw new Error('WASM asset unavailable');
    if(!await tf.setBackend('wasm'))throw new Error('WASM init unavailable');
    await tf.ready();
   }
   tracker=new WebEyeTrack(base.href);
   const initialized=await tracker.initialize(value=>{phase=value;self.postMessage({type:'phase',phase:value});});
   if(initialized.fallback)fallback='wasm-warmup';
   self.postMessage({type:'ready',provider:{backend:tf.getBackend()==='wasm'?'wasm':'cpu',simd:tf.getBackend()==='wasm'&&tf.env().getBool('WASM_HAS_SIMD_SUPPORT'),threads:tf.getBackend()==='wasm'?getThreadsCount():1,warmupMs:initialized.warmupMs,fallback}});
  }catch(e){
   // Do not export exception strings, URLs or stacks.
   self.postMessage({type:'error',phase,code:classifyFailure(e,true)});
 }
 }else if(data.type==='bino-reset'){binocular.reset(data.enabled);}
 else if(data.type==='bino-train'){binocular.train(data.index,data.ids,data.target,data.width,data.height);}
 else if(data.type==='eye-setup'){binocular.reset(binocular.enabled);if(busy)setupPending=true;else tracker?.beginEyeSetup();}
 else if(data.type==='frame'&&tracker&&!busy){
  busy=true;
  try{
   const result=await tracker.step(data.frame,data.timestamp);
   consecutiveErrors=0;
   const p=result.normPog;
   const point=result.gazeState==='open'&&result.facialLandmarks.length>0&&p.length===2&&p.every(Number.isFinite)?{x:p[0],y:p[1]}:null;
   // Only coordinates, coarse eye opening scalars and timings leave the worker. Frames and eye crops
   // remain ephemeral; do not log, serialize, persist or return landmarks.
   const signal=point?'estimate':result.facialLandmarks.length===0?'no-face':result.eyeDebug.status==='waiting'||result.eyeDebug.status==='collecting'||result.eyeDebug.status==='open'&&result.gazeState==='closed'?'eye-setup':result.eyeDebug.status==='unknown'?'eyes-unknown':result.gazeState==='closed'?'eyes-closed':'no-estimate';
   // No feature vector, image or raw landmark leaves the worker. Per-eye
   // screen estimates are produced only after the nine accepted targets.
   const research=binocular.enabled?binocular.frame(data.id,bothEyeFeatures(result.facialLandmarks,data.frame.width,data.frame.height,!!point&&result.eyeDebug.status==='open'&&result.eyeDebug.ready)):undefined;
   self.postMessage({type:'point',id:data.id,point,signal,research,eyes:eyeDebugRounded(result.eyeDebug),timing:{backend:tf.getBackend()==='wasm'?'wasm':'cpu',detectorMs:Math.round(result.durations.faceLandmarker),preprocessMs:Math.round(result.durations.prepareInput),cnnMs:Math.round(result.durations.blazeGaze),totalMs:Math.round(result.durations.total)}});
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
