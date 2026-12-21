import type { Point } from '../gaze/dwell';
import type { GazeSession,Signal } from './session';
import {fitAffine,applyAffine,representative,type Affine,type Pair} from '../gaze/affine';
type Reply={type:'ready'}|{type:'point';id:number;point:Point|null;signal?:Signal}|{type:'error';message:string};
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
 private cancelInit:(()=>void)|null=null;
 private pairs:Pair[]=[];
 private affine:Affine|null=null;

 async start(onSample:(p:Point|null,signal?:Signal)=>void,onFailure?:(message:string)=>void):Promise<boolean>{
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Для камеры нужен HTTPS или localhost');
  const fail=(message:string)=>{if(!this.stopped){this.stop();onFailure?.(message);}};
  try {
   const worker = new Worker(new URL('./WebEyeTrack.worker.ts',import.meta.url));
   this.worker=worker;
   await new Promise<void>((resolve,reject)=>{
    const timer=window.setTimeout(()=>reject(new Error('Модели WebEyeTrack не загрузились вовремя')),60000);
    this.cancelInit=()=>{clearTimeout(timer);resolve();};
    worker.onmessage=(event:MessageEvent<Reply>)=>{
     if(this.stopped)return;
     const m=event.data;
     if(m.type==='ready'){this.ready=true;clearTimeout(timer);this.cancelInit=null;resolve();}
     else if(m.type==='error'){clearTimeout(timer);reject(new Error(m.message));}
    };
    worker.onerror=()=>{clearTimeout(timer);reject(new Error('Ошибка запуска локального WebEyeTrack'));};
    worker.postMessage({type:'init',assetBase:new URL('./vendor/webeyetrack/',document.baseURI).href});
   });
   if(this.stopped)return false;
   if(!this.ready)throw new Error('Модели WebEyeTrack недоступны');
   worker.onerror=()=>fail('Ошибка WebEyeTrack. Можно выбрать другой движок.');
   worker.onmessage=(event:MessageEvent<Reply>)=>{if(event.data.type==='error')fail(event.data.message);};
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});
   if(this.stopped){stream.getTracks().forEach(t=>t.stop());return false;}
   this.stream=stream;
   const video=document.createElement('video');video.id='webeyetrackVideoFeed';video.hidden=true;
   video.muted=true;video.playsInline=true;video.srcObject=stream;this.video=video;
   document.body.appendChild(video);await video.play();
   if(this.stopped)return false;
   const canvas=document.createElement('canvas');this.canvas=canvas;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas недоступен');
   stream.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>fail('Видеопоток остановлен'),{once:true}));
   worker.onerror=()=>fail('Ошибка WebEyeTrack. Можно выбрать другой движок.');
   worker.onmessage=(event:MessageEvent<Reply>)=>{
    if(this.stopped)return;
    const m=event.data;
    if(m.type==='error'){fail(m.message);return;}
    if(m.type!=='point'||this.busy?.id!==m.id)return;
    const age=performance.now()-this.busy.time;this.busy=null;
    if(age>MAX_FRAME_AGE){onSample(null,'stale');return;}
    if(!m.point){onSample(null,m.signal??'no-estimate');return;}
    const raw={x:m.point.x+.5,y:m.point.y+.5};
    if(!Number.isFinite(raw.x)||!Number.isFinite(raw.y)||Math.abs(raw.x)>3||Math.abs(raw.y)>3){onSample(null,'no-estimate');return;}
    const p=this.affine?applyAffine(this.affine,raw):raw;
    onSample({x:p.x*innerWidth,y:p.y*innerHeight},'estimate');
   };
   const loop=()=>{
    if(this.stopped)return;
    if(this.busy&&performance.now()-this.busy.time>15000){fail('WebEyeTrack перестал отвечать');return;}
    if(!this.busy&&video.readyState>=2&&video.currentTime!==this.lastVideoTime&&video.videoWidth>0){
     this.lastVideoTime=video.currentTime;
     if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){canvas.width=video.videoWidth;canvas.height=video.videoHeight;}
     try{
      ctx.drawImage(video,0,0);const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
      const id=++this.serial;this.busy={id,time:performance.now()};
      worker.postMessage({type:'frame',id,frame,timestamp:performance.now()},[frame.data.buffer]);
     }catch{fail('Не удалось обработать кадр');return;}
    }
    this.raf=requestAnimationFrame(loop);
   };
   this.raf=requestAnimationFrame(loop);return true;
  }catch(e){if(this.stopped)return false;this.stop();throw e;}
 }
 getStream(){return this.stream;}
 record(_target:Point){} // training uses only completed target coordinates, not eye images
 async clear(){this.pairs=[];this.affine=null;}
 completeTarget(target:Point,samples:Point[],index:number,width:number,height:number){
  if(this.stopped||this.affine||index!==this.pairs.length)throw new Error('Калибровка прервана');
  const raw=representative(samples);
  this.pairs.push({raw:{x:raw.x/width,y:raw.y/height},target:{x:target.x/width,y:target.y/height}});
  if(this.pairs.length===9){this.affine=fitAffine(this.pairs);this.pairs=[];}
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
