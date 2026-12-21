import { mkdirSync,cpSync,existsSync,readFileSync,writeFileSync,readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const client=fileURLToPath(new URL('../',import.meta.url));
const target=resolve(client,'public/vendor/webeyetrack');
const commit='5c0a7548df1c70a6739debadd1e16ab795d1b5ee';
const raw='https://raw.githubusercontent.com/RedForestAI/WebEyeTrack/'+commit+'/';
const assets=[
 ['model/model.json','js/example-app/public/web/model.json','a214f074ccd4724cf4ebf008814a05485e7eaa5faf5aaeb85e66b24a1af55688'],
 ['model/group1-shard1of1.bin','js/example-app/public/web/group1-shard1of1.bin','c030a762a2d21ac0f3c59700a723b2d8790f2003b3f8e72fbe31129fcb234e58'],
 ['face_landmarker.task','python/webeyetrack/model_weights/face_landmarker_v2_with_blendshapes.task','64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff']
];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
mkdirSync(resolve(target,'model'),{recursive:true});
for(const [to,from,expected] of assets){
 const p=resolve(target,to);
 if(existsSync(p)&&sha(readFileSync(p))===expected)continue;
 let bytes;
 try {
  const response=await fetch(raw+from,{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('HTTP '+response.status);
  bytes=Buffer.from(await response.arrayBuffer());
 }catch{
  // Node's fetch on some Linux/corporate setups does not honor HTTPS_PROXY.
  // curl is a build-time fallback only; the URLs and digests above are fixed.
  bytes=execFileSync('curl',['--fail','--silent','--show-error','--location','--max-time','45',raw+from],{maxBuffer:10*1024*1024});
 }
 if(sha(bytes)!==expected)throw new Error('WebEyeTrack model hash mismatch: '+to);
 writeFileSync(p,bytes);
}
const runtime=resolve(client,'node_modules/@mediapipe/tasks-vision');
cpSync(resolve(runtime,'wasm'),resolve(target,'wasm'),{recursive:true});
const tfWasm=resolve(client,'node_modules/@tensorflow/tfjs-backend-wasm');
const tfWasmPkg=JSON.parse(readFileSync(resolve(tfWasm,'package.json'),'utf8'));
const tfWasmFiles=['tfjs-backend-wasm.wasm','tfjs-backend-wasm-simd.wasm','tfjs-backend-wasm-threaded-simd.wasm'];
mkdirSync(resolve(target,'tfjs-wasm'),{recursive:true});
for(const f of tfWasmFiles)cpSync(resolve(tfWasm,'dist',f),resolve(target,'tfjs-wasm',f));
const license=resolve(client,'src/vendor/webeyetrack/LICENSE');
if(existsSync(license))cpSync(license,resolve(target,'LICENSE'));
const pkg=JSON.parse(readFileSync(resolve(runtime,'package.json'),'utf8'));
// Preserve notices of all runtime dependencies used by the bundled worker.
const lock=JSON.parse(readFileSync(resolve(client,'package-lock.json'),'utf8'));
const notices=[], seen=new Set(), queue=['@mediapipe/tasks-vision','@tensorflow/tfjs','@tensorflow/tfjs-backend-wasm','ml-matrix'].map(n=>'node_modules/'+n);
function locate(from,name){
 let path=from;
 while(path){
  const nested=path+'/node_modules/'+name;
  if(lock.packages[nested])return nested;
  const cut=path.lastIndexOf('/node_modules/');if(cut<0)break;path=path.slice(0,cut);
 }
 return 'node_modules/'+name;
}
while(queue.length){
 const path=queue.shift();if(seen.has(path))continue;seen.add(path);
 const meta=lock.packages[path];if(!meta)continue;
 const dir=resolve(client,path);
 const info=JSON.parse(readFileSync(resolve(dir,'package.json'),'utf8'));
 const files=readdirSync(dir).filter(n=>/^(licenses?|notice|copying)(\..*)?$/i.test(n));
 const sub=path.replaceAll('/','__').replaceAll('@','_');
 const dst=resolve(target,'runtime-notices',sub);mkdirSync(dst,{recursive:true});
 for(const name of files)cpSync(resolve(dir,name),resolve(dst,name),{recursive:true});
 notices.push({name:info.name,version:info.version,license:info.license??meta.license??'see upstream',repository:info.repository??null,files:files.map(n=>'runtime-notices/'+sub+'/'+n),integrity:meta.integrity??null});
 for(const dep of Object.keys(meta.dependencies??{}))queue.push(locate(path,dep));
}
writeFileSync(resolve(target,'runtime-notices.json'),JSON.stringify(notices,null,2)+'\n');
const provenance={
  upstream:'https://github.com/RedForestAI/WebEyeTrack',commit,license:'MIT',mediapipeVersion:pkg.version,tfjsWasm:{version:tfWasmPkg.version,commit:'5f8c90682cb59baff9b948028371dbbc85119243',integrity:lock.packages['node_modules/@tensorflow/tfjs-backend-wasm'].integrity,assets:tfWasmFiles.map(name=>({path:'tfjs-wasm/'+name,sha256:sha(readFileSync(resolve(target,'tfjs-wasm',name)))}))},assets:assets.map(([path,from,sha256])=>({path,url:raw+from,sha256}))
};
writeFileSync(resolve(target,'provenance.json'),JSON.stringify(provenance,null,2)+'\n');
const manifestPath=resolve(client,'public/licenses/build-source.json');
if(existsSync(manifestPath)){const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));manifest.webeyetrack=provenance;writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');}
