import type { Point } from './dwell';
export const TRAIN = [
  [.12,.14],[.5,.14],[.88,.14], [.88,.5],[.5,.5],[.12,.5],
  [.12,.86],[.5,.86],[.88,.86],
] as const;
export const VERIFY = [[.25,.33],[.75,.33],[.25,.70],[.75,.70]] as const;
export const TARGETS = [...TRAIN, ...VERIFY];
export const SETTLE_MS = 800;
export const REQUIRED_SAMPLES = 9;
export const SAMPLE_SPAN_MS = 1100;
export const TARGET_TIMEOUT = 18000;
export const targetPoint = (index: number, width: number, height: number): Point =>
  ({x: TARGETS[index][0] * width, y: TARGETS[index][1] * height});

export function validationPass(errors: number[], minViewport: number) {
  if (errors.length < REQUIRED_SAMPLES || !Number.isFinite(minViewport) || minViewport <= 0 ||
      errors.some(e => !Number.isFinite(e) || e < 0)) return false;
  const sorted = [...errors].sort((a,b)=>a-b);
  return sorted[Math.floor(sorted.length / 2)] <= minViewport * .12 &&
    sorted.filter(e => e <= minViewport * .18).length >= Math.ceil(sorted.length * .8);
}

export class Calibration {
  index = 0;
  started: number;
  firstValid: number | null = null;
  lastValid: number | null = null;
  samples: number[] = [];
  validation: boolean[] = [];
  constructor(now: number) { this.started = now; }
  step(now: number, p: Point | null, width: number, height: number, record: (p: Point) => void):
  'waiting' | 'next' | 'passed' | 'failed' {
    if (now - this.started > TARGET_TIMEOUT) return 'failed';
    if (now - this.started < SETTLE_MS) return 'waiting';
    const target = targetPoint(this.index,width,height);
    const training = this.index < TRAIN.length;
    // Before the first model estimate exists, WebGazer records the newest available eye features.
    if (training) record(target);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) {
      this.samples=[]; this.firstValid=null; this.lastValid=null;
      return 'waiting';
    }
    if (this.lastValid !== null && (now < this.lastValid || now-this.lastValid > 650)) {
      this.samples=[]; this.firstValid=null;
    }
    if (this.firstValid === null) this.firstValid=now;
    this.lastValid=now;
    this.samples.push(Math.hypot(p.x-target.x,p.y-target.y));
    if (this.samples.length < REQUIRED_SAMPLES || now-this.firstValid < SAMPLE_SPAN_MS) return 'waiting';
    if (!training) this.validation.push(validationPass(this.samples,Math.min(width,height)));
    this.index++;
    this.started=now; this.samples=[]; this.firstValid=null; this.lastValid=null;
    if (this.index < TARGETS.length) return 'next';
    return this.validation.length === VERIFY.length && this.validation.every(Boolean) ? 'passed':'failed';
  }
}
