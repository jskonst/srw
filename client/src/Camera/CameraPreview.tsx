import {useEffect,useRef,useState} from 'react';
import type {GazeSession} from './session';

export default function CameraPreview({session,side='right',onHide}:{session:GazeSession|null;side?:'left'|'right';onHide:()=>void}){
 const ref=useRef<HTMLVideoElement>(null);
 const [live,setLive]=useState(false);
 useEffect(()=>{
  const video=ref.current;if(!video)return;
  const sync=()=>{
   const stream=session?.getStream()??null;
   if(video.srcObject!==stream){
    video.srcObject=stream;
    if(stream)void video.play().catch(()=>{});
   }
   setLive(!!stream?.getVideoTracks().some(t=>t.readyState==='live')&&video.readyState>=2);
  };
  sync();const timer=window.setInterval(sync,200);
  return ()=>{clearInterval(timer);video.pause();video.srcObject=null;};
 },[session]);
 return <aside className={'camera-preview '+side} aria-label="Локальный предпросмотр камеры">
   <div className="preview-heading"><span>{live?'● Видео работает':'○ Ожидание видео'}</span><button aria-label="Закрыть предпросмотр камеры" onClick={onHide}>×</button></div>
   <video ref={ref} autoPlay muted playsInline aria-label="Изображение веб-камеры" />
   <small>Локально, зеркально. Без записи.</small>
 </aside>;
}
