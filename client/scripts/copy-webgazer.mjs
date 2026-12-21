import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const client = fileURLToPath(new URL('../', import.meta.url));
const pkg = resolve(client, 'node_modules/webgazer');
const target = resolve(client, 'public/vendor/webgazer');
mkdirSync(target, { recursive: true });
cpSync(resolve(pkg, 'dist/webgazer.js'), resolve(target, 'webgazer.js'));
cpSync(resolve(pkg, 'dist/mediapipe'), resolve(target, 'mediapipe'), { recursive: true });
cpSync(resolve(pkg, 'LICENSE.md'), resolve(target, 'LICENSE.md'));

// Preserve upstream source as shipped in the exact pinned npm release.
cpSync(resolve(pkg, 'src'), resolve(target, 'source/src'), { recursive: true });
cpSync(resolve(pkg, 'package.json'), resolve(target, 'source/package.json'));
cpSync(resolve(pkg, 'README.md'), resolve(target, 'source/README.md'));
cpSync(resolve(pkg, 'LICENSE.md'), resolve(target, 'source/LICENSE.md'));
cpSync(resolve(pkg, 'dist/webgazer.js.map'), resolve(target, 'webgazer.js.map'));

// Build provenance: only a strictly validated public commit id is emitted.
const slug = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(process.env.GITHUB_REPOSITORY ?? '') ? process.env.GITHUB_REPOSITORY : 'jskonst/srw';
const repo = 'https://github.com/'+slug;
const sha = /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? '') ? process.env.GITHUB_SHA : null;
const lock=JSON.parse(readFileSync(resolve(client,'package-lock.json'),'utf8'));
const webgazer=lock.packages['node_modules/webgazer'];
mkdirSync(resolve(client,'public/licenses'), {recursive:true});
writeFileSync(resolve(client,'public/licenses/build-source.json'),JSON.stringify({
  repository:repo,
  license:lock.packages[''].license,
  commit:sha,
  source:sha ? repo+'/tree/'+sha : repo,
  sourceArchive:sha ? repo+'/archive/'+sha+'.tar.gz' : null,
  webgazer:{version:webgazer.version,package:webgazer.resolved,integrity:webgazer.integrity,upstream:'https://github.com/brownhci/WebGazer'}
},null,2)+'\n');
