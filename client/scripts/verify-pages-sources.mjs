import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const dist=resolve('dist');
const packages=JSON.parse(readFileSync('package-lock.json','utf8')).packages;
const lock=packages['node_modules/webgazer'];
const source=JSON.parse(readFileSync(resolve(dist,'licenses/build-source.json'),'utf8'));
if (!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??'') || source.commit!==process.env.GITHUB_SHA) {
  throw new Error('Published source does not identify this exact commit');
}
if (source.license!=='GPL-3.0-or-later' || source.license!==packages[''].license) {
  throw new Error('Missing or inconsistent application license metadata');
}
if (source.webgazer.version!==lock.version || source.webgazer.integrity!==lock.integrity) {
  throw new Error('Source manifest differs from pinned WebGazer');
}
const tgz=resolve(dist,'vendor/webgazer/webgazer-'+lock.version+'.tgz');
const digest='sha512-'+createHash('sha512').update(readFileSync(tgz)).digest('base64');
if (digest!==lock.integrity) throw new Error('WebGazer archive integrity mismatch');
if (!statSync(resolve(dist,'licenses/srw-source.tar.gz')).size) throw new Error('Missing application source archive');
console.log('Verified exact commit and WebGazer registry archive integrity');

// The separately self-hosted WebEyeTrack assets must survive the Pages build byte-for-byte.
const eye=JSON.parse(readFileSync(resolve(dist,'vendor/webeyetrack/provenance.json'),'utf8'));
if (eye.commit!=='5c0a7548df1c70a6739debadd1e16ab795d1b5ee'||source.webeyetrack?.commit!==eye.commit)throw new Error('WebEyeTrack provenance mismatch');
for(const asset of eye.assets){
 const actual=createHash('sha256').update(readFileSync(resolve(dist,'vendor/webeyetrack',asset.path))).digest('hex');
 if(actual!==asset.sha256)throw new Error('WebEyeTrack deployed asset hash mismatch: '+asset.path);
}
for(const name of ['vision_wasm_internal.js','vision_wasm_internal.wasm','vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm']){
 if(!statSync(resolve(dist,'vendor/webeyetrack/wasm',name)).size)throw new Error('Missing local WASM: '+name);
}
console.log('Verified WebEyeTrack model provenance and local runtime assets');

const tfWasm=eye.tfjsWasm, wasmLock=packages['node_modules/@tensorflow/tfjs-backend-wasm'];
if(tfWasm.version!==wasmLock.version||tfWasm.integrity!==wasmLock.integrity||tfWasm.commit!=='5f8c90682cb59baff9b948028371dbbc85119243')throw Error('WASM package provenance mismatch');
for(const asset of tfWasm.assets){
 const actual=createHash('sha256').update(readFileSync(resolve(dist,'vendor/webeyetrack',asset.path))).digest('hex');
 if(actual!==asset.sha256)throw Error('TensorFlow WASM asset hash mismatch');
}
console.log('Verified pinned TensorFlow WASM package provenance and local binary hashes');
