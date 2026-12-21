import type {Point} from './dwell';
import {median,representative} from './affine';

// Experimental 2-D screen mapping, not stereo depth or a clinical eye tracker.
export type EyeFeatures={left:Point;right:Point};
export type ResearchEstimate={left:Point|null;right:Point|null;fused:Point|null;hybrid?:Point|null};
export type ResearchState='collecting'|'ready'|'insufficient-geometry'|'unstable-fit';
export type ResearchFrame={frameId:number;state:ResearchState;estimate:ResearchEstimate|null;leftWeight?:number;disagreementLimit?:number};
export type ResearchMetric={count:number;available:number;medianPx:number|null;within18Pct:number;pass:boolean};
export type ResearchComparison={index:number;baseline:ResearchMetric;left:ResearchMetric;right:ResearchMetric;fused:ResearchMetric;hybrid?:ResearchMetric};
const finite=(p:Point|null|undefined):p is Point=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const bounded=(p:Point)=>Math.abs(p.x)<=4&&Math.abs(p.y)<=4;
const eyeIds={left:{corners:[362,263],iris:[473,474,475,476,477]},right:{corners:[33,133],iris:[468,469,470,471,472]}};
// Eye local axes: normalize translation, roll and apparent width in pixel
// space (normalized MediaPipe x/y have different physical scales).
export function irisFeature(landmarks:readonly Point[],side:'left'|'right',width:number,height:number):Point|null{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null;
 const ids=eyeIds[side],all=[...ids.corners,...ids.iris].map(i=>landmarks[i]);
 if(all.some(p=>!finite(p)||p.x<0||p.x>1||p.y<0||p.y>1))return null;
 const [a,b,c,...ring]=all.map(p=>({x:p.x*width,y:p.y*height}));
 const dx=b.x-a.x,dy=b.y-a.y,w=Math.hypot(dx,dy);
 if(w<12)return null;
 const local=(p:Point)=>({x:((p.x-a.x)*dx+(p.y-a.y)*dy)/(w*w)-.5,y:(-(p.x-a.x)*dy+(p.y-a.y)*dx)/(w*w)});
 const center=local(c),ringLocal=ring.map(local);
 const radii=ringLocal.map(p=>Math.hypot(p.x-center.x,p.y-center.y));
 const ringCenter=representative(ringLocal);
 if(Math.abs(center.x)>.48||Math.abs(center.y)>.45||radii.some(r=>r<.025||r>.4)||Math.hypot(ringCenter.x-center.x,ringCenter.y-center.y)>.10)return null;
 return center;
}
export function bothEyeFeatures(landmarks:readonly Point[],width:number,height:number,eyesOpen:boolean):EyeFeatures|null{
 if(!eyesOpen)return null;
 const left=irisFeature(landmarks,'left',width,height),right=irisFeature(landmarks,'right',width,height);
 return left&&right?{left,right}:null;
}
type EyePair={raw:Point;target:Point};
type EyeModel={mean:Point;scale:Point;x:[number,number,number];y:[number,number,number]};
export type BinocularModel={left:EyeModel;right:EyeModel;leftWeight:number;disagreementLimit:number;aspect:Point};
function fitEye(pairs:EyePair[]):EyeModel{
 if(pairs.length<8||pairs.some(p=>!finite(p.raw)||!finite(p.target)))throw Error('unstable-fit');
 const n=pairs.length,mean={x:pairs.reduce((s,p)=>s+p.raw.x,0)/n,y:pairs.reduce((s,p)=>s+p.raw.y,0)/n};
 const scale={x:Math.sqrt(pairs.reduce((s,p)=>s+(p.raw.x-mean.x)**2,0)/n),y:Math.sqrt(pairs.reduce((s,p)=>s+(p.raw.y-mean.y)**2,0)/n)};
 // Require real motion in both axes; reject collapsed/collinear geometry.
 if(scale.x<.006||scale.y<.006)throw Error('unstable-fit');
 const coords=pairs.map(p=>({x:(p.raw.x-mean.x)/scale.x,y:(p.raw.y-mean.y)/scale.y}));
 const covariance=coords.reduce((s,p)=>s+p.x*p.y,0)/n;
 if(Math.abs(covariance)>.98)throw Error('unstable-fit');
 // Ridge on standardized slopes, equal weight for each target, no head-pose
 // polynomial or fitted interaction terms. Fixed before verification.
 const a=1.04,b=covariance,det=a*a-b*b;
 function axis(k:'x'|'y'):[number,number,number]{
  const center=pairs.reduce((s,p)=>s+p.target[k],0)/n;
  const u=coords.reduce((s,p,i)=>s+p.x*(pairs[i].target[k]-center),0)/n;
  const v=coords.reduce((s,p,i)=>s+p.y*(pairs[i].target[k]-center),0)/n;
  const x=(a*u-b*v)/det,y=(a*v-b*u)/det;
  if(![x,y,center].every(Number.isFinite)||Math.abs(x)>2||Math.abs(y)>2)throw Error('unstable-fit');
  return [x,y,center];
 }
 return {mean,scale,x:axis('x'),y:axis('y')};
}
function predict(m:EyeModel,p:Point):Point|null{
 const x=(p.x-m.mean.x)/m.scale.x,y=(p.y-m.mean.y)/m.scale.y;
 // Strongly out-of-training feature excursions are not reliable estimates.
 if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>4||Math.abs(y)>4)return null;
 const out={x:m.x[0]*x+m.x[1]*y+m.x[2],y:m.y[0]*x+m.y[1]*y+m.y[2]};
 return finite(out)&&bounded(out)?out:null;
}
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
const distance=(a:Point,b:Point,aspect:Point)=>Math.hypot((a.x-b.x)*aspect.x,(a.y-b.y)*aspect.y);
export type BinocularTarget={target:Point;features:EyeFeatures[]};
export function fitBinocular(targets:BinocularTarget[],width:number,height:number):BinocularModel{
 if(targets.length!==9||width<=0||height<=0||targets.some(t=>t.features.length<9))throw Error('insufficient-geometry');
 const aspect={x:width/Math.min(width,height),y:height/Math.min(width,height)};
 const pairs=(side:'left'|'right')=>targets.map(t=>({target:t.target,raw:representative(t.features.map(f=>f[side]))}));
 const l=pairs('left'),r=pairs('right'),left=fitEye(l),right=fitEye(r);
 const cross=(ps:EyePair[])=>ps.map((held,i)=>{
  const predicted=predict(fitEye(ps.filter((_,j)=>j!==i)),held.raw);
  if(!predicted)throw Error('unstable-fit');
  return predicted;
 });
 const lc=cross(l),rc=cross(r);
 const error=(p:Point[],ps:EyePair[])=>Math.max(.03,median(p.map((q,i)=>distance(q,ps[i].target,aspect))));
 const le=error(lc,l),re=error(rc,r);
 const leftWeight=clamp((1/le**2)/(1/le**2+1/re**2),.25,.75);
 const disagreements=lc.map((p,i)=>distance(p,rc[i],aspect)).sort((a,b)=>a-b);
 const disagreementLimit=clamp(2*disagreements[Math.ceil(disagreements.length*.8)-1]+.05,.10,.25);
 return {left,right,leftWeight,disagreementLimit,aspect};
}
export function estimateBinocular(model:BinocularModel,features:EyeFeatures|null):ResearchEstimate|null{
 if(!features)return null;
 const left=predict(model.left,features.left),right=predict(model.right,features.right);
 const fused=left&&right&&distance(left,right,model.aspect)<=model.disagreementLimit?{x:left.x*model.leftWeight+right.x*(1-model.leftWeight),y:left.y*model.leftWeight+right.y*(1-model.leftWeight)}:null;
 return {left,right,fused};
}
// Feature pairs are confined to the worker, bounded in RAM, and discarded
// after fitting/disable. Only accepted frame IDs enter the training target.
export class BinocularExperiment{
 enabled=false;
 private frameFeatures=new Map<number,EyeFeatures>();
 private targets:BinocularTarget[]=[];
 private model:BinocularModel|null=null;
 private state:ResearchState='collecting';
 reset(enabled:boolean){this.enabled=enabled;this.frameFeatures.clear();this.targets=[];this.model=null;this.state='collecting';}
 frame(id:number,features:EyeFeatures|null):ResearchFrame|undefined{
  if(!this.enabled)return;
  if(this.state==='collecting'&&features){
   this.frameFeatures.set(id,features);
   if(this.frameFeatures.size>512)this.frameFeatures.delete(this.frameFeatures.keys().next().value!);
  }
  return {frameId:id,state:this.state,estimate:this.model?estimateBinocular(this.model,features):null,
   ...(this.model?{leftWeight:this.model.leftWeight,disagreementLimit:this.model.disagreementLimit}:{})};
 }
 train(index:number,ids:(number|null)[],target:Point,width:number,height:number){
  if(!this.enabled||this.state!=='collecting')return;
  const unique=[...new Set(ids.filter((id):id is number=>id!==null))];
  const features=unique.map(id=>this.frameFeatures.get(id)).filter((f):f is EyeFeatures=>!!f);
  this.frameFeatures.clear();
  if(index!==this.targets.length||index>=9||features.length<Math.max(9,Math.ceil(ids.length*.75))){
   this.state='insufficient-geometry';this.targets=[];return;
  }
  this.targets.push({target,features});
  if(this.targets.length===9){
   try{this.model=fitBinocular(this.targets,width,height);this.state='ready';}
   catch{this.state='unstable-fit';}
   this.targets=[];
  }
 }
}
export function compareMethod(points:(Point|null|undefined)[],target:Point,width:number,height:number):ResearchMetric{
 const errors=points.map(p=>finite(p)&&p.x>=0&&p.x<1&&p.y>=0&&p.y<1?Math.hypot(p.x*width-target.x,p.y*height-target.y):Infinity).sort((a,b)=>a-b);
 const available=errors.filter(Number.isFinite).length,count=errors.length;
 const m=errors[Math.floor(count/2)]??Infinity,within=errors.filter(e=>e<=Math.min(width,height)*.18).length;
 return {count,available,medianPx:Number.isFinite(m)?m:null,within18Pct:count?within/count*100:0,
  pass:count>=9&&m<=Math.min(width,height)*.12&&within>=Math.ceil(count*.8)};
}
