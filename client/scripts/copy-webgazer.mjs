import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const client = fileURLToPath(new URL('../', import.meta.url));
const pkg = resolve(client, 'node_modules/webgazer');
const target = resolve(client, 'public/vendor/webgazer');
mkdirSync(target, { recursive: true });
cpSync(resolve(pkg, 'dist/webgazer.js'), resolve(target, 'webgazer.js'));
cpSync(resolve(pkg, 'dist/mediapipe'), resolve(target, 'mediapipe'), { recursive: true });
cpSync(resolve(pkg, 'LICENSE.md'), resolve(target, 'LICENSE.md'));
