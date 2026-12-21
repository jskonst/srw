import type { Point } from './dwell';
import {median} from './affine';
export const TRAIN = [
  [.12,.14],[.5,.14],[.88,.14], [.88,.5],[.5,.5],[.12,.5],
  [.12,.86],[.5,.86],[.88,.86],
] as const;
export const VERIFY = [[.25,.33],[.75,.33],[.25,.70],[.75,.70]] as const;
export const TARGETS = [...TRAIN, ...VERIFY];
export const SETTLE_MS = 800;
export const REQUIRED_SAMPLES = 9;
export const SAMPLE_SPAN_MS = 1100;
export const TARGET_TIMEOUT = 25000;
export const RECORD_INTERVAL_MS=160;
export const targetPoint = (index: number, width: number, height: number): Point =>
  ({x: TARGETS[index][0] * width, y: TARGETS[index][1] * height});

export type Metric={medianPx:number;within18Pct:number;count:number;pass:boolean};
export function validationMetric(errors:number[],minViewport:number):Metric {
  if(errors.length<REQUIRED_SAMPLES||!Number.isFinite(minViewport)||minViewport<=0||
     errors.some(e=>!Number.isFinite(e)||e<0))return {medianPx:Infinity,within18Pct:0,count:errors.length,pass:false};
  const sorted=[...errors].sort((a,b)=>a-b);
  const medianPx=sorted[Math.floor(sorted.length/2)];
  const count=sorted.filter(e=>e<=minViewport*.18).length;
  return {medianPx,within18Pct:count/sorted.length*100,count:sorted.length,
    pass:medianPx<=minViewport*.12&&count>=Math.ceil(sorted.length*.8)};
}
export function validationPass(errors: number[], minViewport: number) {
  return validationMetric(errors,minViewport).pass;
}
export class Calibration {
  index = 0;
  started: number;
  firstValid: number | null = null;
  lastValid: number | null = null;
  samples: number[] = [];
  positions: Point[]=[];
  validation: boolean[] = [];
  metrics:Metric[]=[];
  failure:string|null=null;
  recorded=0;
  private lastRecord=-Infinity;
  constructor(now: number,private rawTraining=false,readonly recordLimit?:number) { this.started = now; }
  private resetSamples(){this.samples=[];this.positions=[];this.firstValid=null;this.lastValid=null;}
  expire(now:number){
    if(this.lastValid!==null&&now-this.lastValid>650)this.resetSamples();
  }
  summary(){
    if(!this.metrics.length)return '';
    const error=median(this.metrics.map(m=>m.medianPx));
    const passed=this.metrics.filter(m=>m.pass).length;
    return 'Проверка '+passed+'/'+this.metrics.length+' точек; медианная ошибка '+Math.round(error)+' px.';
  }
  step(now: number, p: Point | null, width: number, height: number, record: (p: Point) => unknown,
    completeTarget?:(target:Point,samples:Point[],index:number)=>void):
  'waiting' | 'next' | 'passed' | 'failed' {
    if (now - this.started > TARGET_TIMEOUT) return 'failed';
    if (now - this.started < SETTLE_MS) return 'waiting';
    const target = targetPoint(this.index,width,height);
    const training = this.index < TRAIN.length;
    // Before the first model estimate exists, WebGazer records the newest available eye features.
    if(training){
      if(this.recordLimit===undefined)record(target);
      else if(this.recorded<this.recordLimit&&now-this.lastRecord>=RECORD_INTERVAL_MS){
        this.lastRecord=now;
        if(record(target)===true)this.recorded++;
      }
    }
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        (!(training&&this.rawTraining)&&(p.x < 0 || p.y < 0 || p.x >= width || p.y >= height))) {
      this.resetSamples();return 'waiting';
    }
    if (this.lastValid !== null && (now < this.lastValid || now-this.lastValid > 650)) {
      this.resetSamples();
    }
    if (this.firstValid === null) this.firstValid=now;
    this.lastValid=now;
    this.samples.push(Math.hypot(p.x-target.x,p.y-target.y));
    this.positions.push({x:p.x,y:p.y});
    if (this.samples.length < REQUIRED_SAMPLES || now-this.firstValid < SAMPLE_SPAN_MS ||
        (training&&this.recordLimit!==undefined&&this.recorded<this.recordLimit)) return 'waiting';
    if(training){
      try{completeTarget?.(target,this.positions,this.index);}catch(error){
        this.failure=error instanceof Error?error.message:'Не удалось откалибровать модель';
        this.resetSamples();return 'failed';
      }
    }else{
      const metric=validationMetric(this.samples,Math.min(width,height));
      this.metrics.push(metric);this.validation.push(metric.pass);
    }
    this.index++;
    this.started=now;this.resetSamples();this.recorded=0;this.lastRecord=-Infinity;
    if (this.index < TARGETS.length) return 'next';
    return this.validation.length === VERIFY.length && this.validation.every(Boolean) ? 'passed':'failed';
  }
}
