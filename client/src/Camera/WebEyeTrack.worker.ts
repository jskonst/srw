import * as tf from '@tensorflow/tfjs';
import WebEyeTrack from '../vendor/webeyetrack/WebEyeTrack';
type Request={type:'init';assetBase:string}|{type:'frame';id:number;frame:ImageData;timestamp:number};
let tracker:WebEyeTrack|null=null;
let busy=false;
self.onmessage=async({data}:MessageEvent<Request>)=>{
 if(data.type==='init'){
  try{
   const base=new URL(data.assetBase);
   if(base.origin!==self.location.origin)throw new Error('Модели должны находиться на том же origin');
   await tf.setBackend('cpu');await tf.ready();
   tracker=new WebEyeTrack(base.href);
   await tracker.initialize();
   self.postMessage({type:'ready'});
  }catch(e){self.postMessage({type:'error',message:e instanceof Error?e.message:'Ошибка локальной модели WebEyeTrack'});}
 }else if(data.type==='frame'&&tracker&&!busy){
  busy=true;
  try{
   const result=await tracker.step(data.frame,data.timestamp);
   const p=result.normPog;
   const point=result.gazeState==='open'&&result.facialLandmarks.length>0&&p.length===2&&p.every(Number.isFinite)?{x:p[0],y:p[1]}:null;
   // Only the two coordinates (or null) leave the worker. Frames and eye crops
   // remain ephemeral; do not log, serialize, persist or return landmarks.
   const signal=point?'estimate':result.facialLandmarks.length===0?'no-face':result.gazeState==='closed'?'eyes-closed':'no-estimate';
   self.postMessage({type:'point',id:data.id,point,signal});
  }catch{self.postMessage({type:'point',id:data.id,point:null,signal:'processing-error'});}
  finally{busy=false;}
 }
};
