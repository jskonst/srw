import type {ResearchFrame} from '../gaze/binocular';
import type {EyeDebug} from '../gaze/eyeOpening';
import type { Point } from '../gaze/dwell';
import {EngineError,cameraError,phaseText,type GazeSession,type Signal,type EnginePhase,type ErrorCode,type FrameTiming,type ModelProvider} from './session';
import {fitAffine,applyAffine,representative,type Affine,type Pair} from '../gaze/affine';
type Reply={type:'ready';provider?:ModelProvider}|{type:'phase';phase:'backend'|'wasm'|'cnn'|'warmup'}|{type:'point';id:number;point:Point|null;signal?:Signal;code?:ErrorCode;eyes?:EyeDebug;timing?:FrameTiming;research?:ResearchFrame}|{type:'error';phase?:EnginePhase;code?:ErrorCode;message?:string};
const MAX_FRAME_AGE=650;
export class WebEyeTrackSession implements GazeSession {
 readonly rawTraining=true;
 private stopped=false;
 private worker:Worker|null=null;
 private stream:MediaStream|null=null;
 private video:HTMLVideoElement|null=null;
 private canvas:HTMLCanvasElement|null=null;
 private raf=0;
 private serial=0;
 private busy:{id:number;time:number}|null=null;
 private lastVideoTime=-1;
 private ready=false;
 private eyeSetupStarted=false;
 private ignoreThrough=0;
 private cancelInit:(()=>void)|null=null;
 private pairs:Pair[]=[];
 private affine:Affine|null=null;
 private experiment=false;
 private researchActive=false;

 async start(onSample:(p:Point|null,signal?:Signal,latencyMs?:number,errorCode?:ErrorCode,eyes?:EyeDebug,timing?:FrameTiming,visualOnly?:Point,research?:ResearchFrame)=>void,onFailure?:(message:string,code?:ErrorCode)=>void,onPhase?:(phase:EnginePhase)=>void,onProvider?:(provider:ModelProvider)=>void):Promise<boolean>{
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new EngineError('camera-permission','unsupported','Для камеры нужен HTTPS или localhost');
  if(typeof Worker==='undefined'||typeof WebAssembly==='undefined'||typeof OffscreenCanvas==='undefined')
    throw new EngineError('worker','unsupported','Браузер не поддерживает Web Worker/WASM/OffscreenCanvas. Попробуйте обновлённый Chromium или WebGazer.');
  let currentPhase:EnginePhase='worker';
  const phase=(value:EnginePhase)=>{currentPhase=value;onPhase?.(value);};
  const fail=(message:string,code:ErrorCode='unknown')=>{if(!this.stopped){this.stop();onFailure?.(message,code);}};
  const modelFault=(code:ErrorCode='model-load')=>new EngineError(currentPhase,code,phaseText[currentPhase]+': '+
    (code==='timeout'?'превышено время ожидания. Повторите запуск при стабильной сети.':
     code==='asset-fetch'?'файлы модели не загрузились. Обновите страницу (Ctrl+F5), проверьте сеть.':
     code==='graphics-context'?'нет совместимого WebGL/OffscreenCanvas в worker. Попробуйте обновлённый Chromium или WebGazer.':
     code==='wasm-runtime'?'не запустился WASM. Попробуйте обновить браузер или WebGazer.':
     'не удалось запустить локальный компонент. Попробуйте обновить браузер или WebGazer.'));
  try {
   phase('worker');
   const initializeWorker=async(forceCpu=false)=>{
    const worker=new Worker(new URL('./WebEyeTrack.worker.ts',import.meta.url));
    this.worker=worker;
    await new Promise<void>((resolve,reject)=>{
     let timer=0;
     const watchdog=()=>{clearTimeout(timer);timer=window.setTimeout(()=>reject(modelFault('timeout')),currentPhase==='backend'?15000:90000);};
     watchdog();this.cancelInit=()=>{clearTimeout(timer);resolve();};
     worker.onmessage=(event:MessageEvent<Reply>)=>{
      if(this.stopped||this.worker!==worker)return;
      const m=event.data;
      if(m.type==='phase'){phase(m.phase);watchdog();}
      else if(m.type==='ready'){this.ready=true;if(m.provider)onProvider?.(m.provider);clearTimeout(timer);this.cancelInit=null;resolve();}
      else if(m.type==='error'){clearTimeout(timer);if(m.phase)phase(m.phase);reject(modelFault(m.code??'model-load'));}
     };
     worker.onerror=()=>{clearTimeout(timer);reject(modelFault('worker'));};
     worker.postMessage({type:'init',assetBase:new URL('./vendor/webeyetrack/',document.baseURI).href,forceCpu});
    });
    return worker;
   };
   let worker:Worker;
   try{worker=await initializeWorker();}
   catch(error){
    if(this.stopped)return false;
    if((currentPhase as EnginePhase)!=='backend')throw error;
    // Some WASM load errors leave the TF.js engine pending indefinitely.
    // Terminate it and initialize the CPU backend in an isolated fresh worker.
    this.worker?.terminate();this.cancelInit=null;this.ready=false;
    phase('worker');worker=await initializeWorker(true);
   }
   if(this.stopped)return false;
   if(!this.ready)throw new Error('Модели WebEyeTrack недоступны');
   worker.onerror=()=>fail('Ошибка WebEyeTrack. Можно выбрать другой движок.','worker');
   worker.onmessage=(event:MessageEvent<Reply>)=>{if(event.data.type==='error')fail('Ошибка локального WebEyeTrack',event.data.code??'worker');};
   phase('camera-permission');
   let stream:MediaStream;
   try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});}
   catch(e){const code=cameraError(e);throw new EngineError('camera-permission',code,code==='permission-denied'?'Нет разрешения на камеру. Проверьте значок камеры в браузере.':code==='camera-not-found'?'Веб-камера не найдена.':code==='camera-busy'?'Камера занята другим приложением.':'Не удалось получить видеопоток. Повторите запуск.');}
   if(this.stopped){stream.getTracks().forEach(t=>t.stop());return false;}
   this.stream=stream;
   const video=document.createElement('video');video.id='webeyetrackVideoFeed';video.hidden=true;
   video.muted=true;video.playsInline=true;video.srcObject=stream;this.video=video;
   phase('video');document.body.appendChild(video);
   let videoTimer=0;
   try{await Promise.race([video.play(),new Promise<void>((_,reject)=>{videoTimer=window.setTimeout(()=>reject(new Error('video timeout')),15000);})]);}
   catch{throw new EngineError('video','video-play','Не удалось воспроизвести камеру. Повторите запуск.');}
   finally{clearTimeout(videoTimer);}
   if(this.stopped)return false;
   const canvas=document.createElement('canvas');this.canvas=canvas;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas недоступен');
   stream.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>fail('Видеопоток остановлен','stream-ended'),{once:true}));
   worker.onerror=()=>fail('Ошибка WebEyeTrack. Можно выбрать другой движок.','worker');
   worker.onmessage=(event:MessageEvent<Reply>)=>{
    if(this.stopped)return;
    const m=event.data;
    if(m.type==='error'){fail(m.code==='graphics-context'?'Браузер потерял графический контекст WebEyeTrack. Проверьте аппаратное ускорение/WebGL или попробуйте другой браузер.':'WebEyeTrack не может стабильно обработать кадры. Камера остановлена.',m.code??'worker');return;}
    if(m.type!=='point'||this.busy?.id!==m.id)return;
    if(currentPhase==='ready')phase('tracking');
    const age=performance.now()-this.busy.time;this.busy=null;
    if(!stream.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted&&t.enabled)){onSample(null,'stale',age);return;}
    if(m.id<=this.ignoreThrough)return;
    if(!m.point||!this.eyeSetupStarted||m.eyes?.status!=='open'||!m.eyes.ready){onSample(null,age>MAX_FRAME_AGE?'stale':m.point?'eye-setup':m.signal??'no-estimate',age,m.code,age>MAX_FRAME_AGE?undefined:m.eyes,m.timing);return;}
    const raw={x:m.point.x+.5,y:m.point.y+.5};
    if(!Number.isFinite(raw.x)||!Number.isFinite(raw.y)||Math.abs(raw.x)>3||Math.abs(raw.y)>3){onSample(null,'no-estimate',age,undefined,m.eyes,m.timing);return;}
    const p=this.affine?applyAffine(this.affine,raw):raw;
    const screen={x:p.x*innerWidth,y:p.y*innerHeight};
    if(!Number.isFinite(screen.x)||!Number.isFinite(screen.y)){onSample(null,'no-estimate',age,undefined,m.eyes,m.timing);return;}
    // This extra parameter is visual feedback only: never a training or dwell sample.
    if(age>MAX_FRAME_AGE){onSample(null,'stale',age,undefined,undefined,m.timing,screen);return;}
    onSample(screen,'estimate',age,undefined,m.eyes,m.timing,undefined,this.researchActive&&m.research?.frameId===m.id?m.research:undefined);
   };
   const loop=()=>{
    if(this.stopped)return;
    if(this.busy&&performance.now()-this.busy.time>15000){fail('WebEyeTrack перестал отвечать','timeout');return;}
    if(!this.busy&&stream.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted&&t.enabled)&&video.readyState>=2&&video.currentTime!==this.lastVideoTime&&video.videoWidth>0){
     this.lastVideoTime=video.currentTime;
     if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){canvas.width=video.videoWidth;canvas.height=video.videoHeight;}
     try{
      ctx.drawImage(video,0,0);const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
      const id=++this.serial;this.busy={id,time:performance.now()};
      worker.postMessage({type:'frame',id,frame,timestamp:performance.now()},[frame.data.buffer]);
     }catch{fail('Не удалось обработать кадр','frame');return;}
    }
    this.raf=requestAnimationFrame(loop);
   };
   phase('ready');this.raf=requestAnimationFrame(loop);return true;
  }catch(e){if(this.stopped)return false;this.stop();throw e;}
 }
 beginEyeSetup(){if(this.stopped)return;this.eyeSetupStarted=true;this.ignoreThrough=this.serial;this.affine=null;this.pairs=[];this.cancelExperiment();this.worker?.postMessage({type:'eye-setup'});}
 getStream(){return this.stream;}
 record(_target:Point){} // training uses only completed target coordinates, not eye images
 setExperiment(enabled:boolean){this.experiment=enabled;this.cancelExperiment();}
 cancelExperiment(){if(!this.researchActive)return;this.researchActive=false;this.ignoreThrough=this.serial;this.worker?.postMessage({type:'bino-reset',enabled:false});}
 async clear(){
  this.pairs=[];this.affine=null;this.cancelExperiment();
  // Only an explicit calibration run starts retaining temporary features.
  if(this.experiment){this.researchActive=true;this.ignoreThrough=this.serial;this.worker?.postMessage({type:'bino-reset',enabled:true});}
 }
 completeTarget(target:Point,samples:Point[],index:number,width:number,height:number,ids:(number|null)[]=[]){
  if(this.stopped||this.affine||index!==this.pairs.length)throw new Error('Калибровка прервана');
  const raw=representative(samples);
  this.pairs.push({raw:{x:raw.x/width,y:raw.y/height},target:{x:target.x/width,y:target.y/height}});
  if(this.pairs.length===9){this.affine=fitAffine(this.pairs);this.pairs=[];}
  if(this.researchActive)this.worker?.postMessage({type:'bino-train',index,ids,target:{x:target.x/width,y:target.y/height},width,height});
 }
 stop(){
  if(this.stopped)return;
  this.stopped=true;this.cancelInit?.();this.cancelInit=null;
  cancelAnimationFrame(this.raf);this.worker?.terminate();this.worker=null;
  this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;
  if(this.video){this.video.pause();this.video.srcObject=null;this.video.remove();this.video=null;}
  if(this.canvas){this.canvas.width=0;this.canvas.height=0;this.canvas=null;}
  this.busy=null;this.pairs=[];this.affine=null;
 }
}
