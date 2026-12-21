import {compareMethod,type ResearchFrame,type ResearchComparison,type ResearchEstimate} from './binocular';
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
export type CalibrationProfile='quick'|'precise';
export type CalibrationConfig={settleMs:number;requiredSamples:number;spanMs:number;recordIntervalMs:number;maxTrainingSpreadPct:number|null};
export const CALIBRATION_PROFILES:Record<CalibrationProfile,CalibrationConfig>={
 quick:{settleMs:SETTLE_MS,requiredSamples:REQUIRED_SAMPLES,spanMs:SAMPLE_SPAN_MS,recordIntervalMs:RECORD_INTERVAL_MS,maxTrainingSpreadPct:null},
 precise:{settleMs:1500,requiredSamples:16,spanMs:2000,recordIntervalMs:400,maxTrainingSpreadPct:10}
};
export type TargetQuality={index:number;count:number;spreadPx:number;spreadPct:number;attempts:number;accepted:boolean};
export function trainingSpread(points:Point[],minViewport:number){
 const center={x:median(points.map(p=>p.x)),y:median(points.map(p=>p.y))};
 const radii=points.map(p=>Math.hypot(p.x-center.x,p.y-center.y)).sort((a,b)=>a-b);
 const spreadPx=radii[Math.max(0,Math.ceil(radii.length*.8)-1)]??Infinity;
 return {spreadPx,spreadPct:spreadPx/minViewport*100};
}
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
  windowId=0;
  collected=false;
  collectedWindow=0;
  private sampleIds:(number|null)[]=[];
  private researchSamples:(ResearchEstimate|null)[]=[];
  researchMetrics:ResearchComparison[]=[];
  validation: boolean[] = [];
  metrics:Metric[]=[];
  failure:string|null=null;
  recorded=0;
  quality:TargetQuality|null=null;
  unstableWindows=0;
  readonly config:CalibrationConfig;
  private lastRecord=-Infinity;
  constructor(now: number,private rawTraining=false,readonly recordLimit?:number,readonly profile:CalibrationProfile='quick',readonly experiment=false) { this.started = now;this.config=CALIBRATION_PROFILES[profile]; }
  private resetSamples(){this.windowId++;this.samples=[];this.positions=[];this.sampleIds=[];this.researchSamples=[];this.firstValid=null;this.lastValid=null;}
  expire(now:number){
    if(this.lastValid!==null&&now-this.lastValid>650)this.resetSamples();
  }
  summary(){
    if(!this.metrics.length)return '';
    const error=median(this.metrics.map(m=>m.medianPx));
    const passed=this.metrics.filter(m=>m.pass).length;
    return 'Проверка '+passed+'/'+this.metrics.length+' точек; медианная ошибка '+Math.round(error)+' px. '+this.metrics.map((m,i)=>(i+1)+': '+Math.round(m.medianPx)+' px, '+Math.round(m.within18Pct)+'% в пределах допуска '+(m.pass?'✓':'✗')).join(' · ');
  }
  timeoutMessage(){
    return this.unstableWindows?'Точка '+(this.index+1)+'/13: не удалось получить стабильную серию за 25 секунд. Проверьте освещение, положение камеры и повторите.':null;
  }
  step(now: number, p: Point | null, width: number, height: number, record: (p: Point) => unknown,
    completeTarget?:(target:Point,samples:Point[],index:number,ids:(number|null)[])=>void,research?:ResearchFrame):
  'waiting' | 'next' | 'passed' | 'failed' {
    this.collected=false;
    if (now - this.started > TARGET_TIMEOUT) {this.failure=this.timeoutMessage();return 'failed';}
    if (now - this.started < this.config.settleMs) return 'waiting';
    const target = targetPoint(this.index,width,height);
    const training = this.index < TRAIN.length;
    // Before the first model estimate exists, WebGazer records the newest available eye features.
    if(training){
      try{
      if(this.recordLimit===undefined)record(target);
      else if(this.recorded<this.recordLimit&&now-this.lastRecord>=this.config.recordIntervalMs){
        this.lastRecord=now;
        if(record(target)===true)this.recorded++;
      }
      }catch{this.failure='Не удалось записать образец калибровки. Повторите настройку.';this.resetSamples();return 'failed';}
    }
    // WebGazer's model changes during feature recording; only evaluate the
    // precise window after all five balanced training records are present.
    if(training&&this.profile==='precise'&&this.recordLimit!==undefined&&this.recorded<this.recordLimit){
      this.resetSamples();return 'waiting';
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
    this.collected=true;this.collectedWindow=this.windowId;
    this.samples.push(Math.hypot(p.x-target.x,p.y-target.y));
    this.positions.push({x:p.x,y:p.y});
    if(this.experiment){this.sampleIds.push(research?.frameId??null);this.researchSamples.push(research?.estimate??null);}
    if (this.samples.length < this.config.requiredSamples || now-this.firstValid < this.config.spanMs ||
        (training&&this.recordLimit!==undefined&&this.recorded<this.recordLimit)) return 'waiting';
    const spread=trainingSpread(this.positions,Math.min(width,height));
    const maxSpread=this.config.maxTrainingSpreadPct;
    const stable=!training||maxSpread===null||spread.spreadPct<=maxSpread;
    this.quality={index:this.index+1,count:this.positions.length,...spread,attempts:this.unstableWindows+1,accepted:stable};
    if(!stable){
      this.unstableWindows++;
      if(this.unstableWindows>=3){
        this.failure='Точка '+(this.index+1)+'/13: нестабильная оценка взгляда (разброс '+Math.round(spread.spreadPx)+' px). Отдохните, поправьте свет или положение камеры и начните заново.';
        return 'failed';
      }
      this.resetSamples();
      return 'waiting';
    }
    if(training){
      try{completeTarget?.(target,this.positions,this.index,this.sampleIds);}catch(error){
        this.failure=error instanceof Error?error.message:'Не удалось откалибровать модель';
        this.resetSamples();return 'failed';
      }
    }else{
      const metric=validationMetric(this.samples,Math.min(width,height));
      this.metrics.push(metric);this.validation.push(metric.pass);
      if(this.experiment){
       const comparison={index:this.index-TRAIN.length+1,baseline:{...metric,available:metric.count,medianPx:Number.isFinite(metric.medianPx)?metric.medianPx:null},
        left:compareMethod(this.researchSamples.map(p=>p?.left),target,width,height),
        right:compareMethod(this.researchSamples.map(p=>p?.right),target,width,height),
        fused:compareMethod(this.researchSamples.map(p=>p?.fused),target,width,height),
        hybrid:compareMethod(this.researchSamples.map(p=>p?.hybrid),target,width,height)};
       this.researchMetrics.push(comparison);
      }
    }
    this.index++;
    this.started=now;this.resetSamples();this.recorded=0;this.unstableWindows=0;this.lastRecord=-Infinity;
    if (this.index < TARGETS.length) return 'next';
    return this.validation.length === VERIFY.length && this.validation.every(Boolean) ? 'passed':'failed';
  }
}
