import * as tf from '@tensorflow/tfjs';
import {setWasmPaths,setThreadsCount} from '@tensorflow/tfjs-backend-wasm';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
const base=new URL('../public/vendor/webeyetrack/',import.meta.url);
const json=JSON.parse(readFileSync(new URL('model/model.json',base),'utf8'));
const bytes=readFileSync(new URL('model/group1-shard1of1.bin',base));
const artifacts={modelTopology:json.modelTopology,weightSpecs:json.weightsManifest.flatMap(g=>g.weights),weightData:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
setWasmPaths(fileURLToPath(new URL('tfjs-wasm/',base)));
setThreadsCount(1);tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT',false);
let baseline;
for(const backend of ['cpu','wasm']){
 if(!await tf.setBackend(backend))throw Error('Backend unavailable: '+backend);
 await tf.ready();
 const model=await tf.loadLayersModel(tf.io.fromMemory(artifacts));
 const image=tf.fill([1,128,512,3],.25),head=tf.tensor2d([[0,.05,.1]]),face=tf.tensor2d([[0,0,60]]);
 const results=[];let output;
 for(let i=0;i<4;i++){
  const t=performance.now();
  output=tf.tidy(()=>Array.from(model.predict([image,head,face]).dataSync()));
  results.push(performance.now()-t);
  if(output.length!==2||!output.every(Number.isFinite))throw Error('Invalid inference output');
 }
 const times=results.slice(1).sort((a,b)=>a-b);
 console.log(JSON.stringify({backend,simd:backend==='wasm'&&tf.env().getBool('WASM_HAS_SIMD_SUPPORT'),warmupMs:Math.round(results[0]),medianMs:Math.round(times[1]),samplesMs:times.map(Math.round),output}));
 if(baseline&&output.some((x,i)=>Math.abs(x-baseline[i])>.001))throw Error('CPU/WASM mismatch');
 baseline=output;
 tf.dispose([image,head,face]);model.dispose();
}
