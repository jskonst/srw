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
