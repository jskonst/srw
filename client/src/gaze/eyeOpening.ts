// Pixel geometry, independent baselines for the two eyes; no images or
// landmarks retained. Numerical thresholds are heuristic, not clinical.
export type EyeStatus = 'waiting'|'collecting'|'open'|'closed'|'unknown';
export type EyeDebug = {status:EyeStatus;count:number;ready:boolean;left:number|null;right:number|null;leftThreshold:number|null;rightThreshold:number|null;leftBlink:number|null;rightBlink:number|null};
type Landmarks = readonly {x:number;y:number}[];
type EyeMeasurement = {left:number|null;right:number|null;leftBlink:number|null;rightBlink:number|null};
const ids={left:[362,385,387,263,373,380],right:[133,158,160,33,144,153]};
export function eyeRatio(landmarks:Landmarks,side:'left'|'right',width:number,height:number):number|null{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null;
 const points=ids[side].map(i=>landmarks[i]);
 if(points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>1||p.y<0||p.y>1))return null;
 const distance=(i:number,j:number)=>Math.hypot((points[i].x-points[j].x)*width,(points[i].y-points[j].y)*height);
 const w=distance(0,3);
 if(w<8)return null; // Too few pixels for a meaningful opening measurement.
 const ratio=(distance(1,5)+distance(2,4))/(2*w);
 return Number.isFinite(ratio)&&ratio<=1?ratio:null;
}
const finite=(v:number|null):v is number=>v!==null&&Number.isFinite(v);
const median=(values:number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const MIN=.075;
const REQUIRED=16;
export class EyeOpeningGate{
 private collecting=false;
 private baseline:{left:number;right:number}|null=null;
 private samples:{left:number;right:number;at:number}[]=[];
 get ready(){return this.baseline!==null;}
 begin(){this.collecting=true;this.baseline=null;this.samples=[];}
 clear(){this.collecting=false;this.baseline=null;this.samples=[];}
 update(m:EyeMeasurement,now:number):EyeDebug{
  const {left,right,leftBlink,rightBlink}=m;
  const known=finite(left)&&finite(right)&&finite(leftBlink)&&finite(rightBlink)&&leftBlink>=0&&rightBlink>=0&&leftBlink<=1&&rightBlink<=1;
  const tl=this.baseline?Math.max(MIN,this.baseline.left*.55):null;
  const tr=this.baseline?Math.max(MIN,this.baseline.right*.55):null;
  let status:EyeStatus='waiting';
  if(this.collecting){
   // User looks naturally at the screen, not at a prescribed eye-opening angle.
   // Require independent detector blink score as well as visible lid separation
   // so closed eyes cannot become a baseline.
   if(!known||left<MIN*1.35||right<MIN*1.35||leftBlink>.35||rightBlink>.35){this.samples=[];}
   else {
    if(this.samples.length&&(now<=this.samples.at(-1)!.at||now-this.samples.at(-1)!.at>500))this.samples=[];
    this.samples.push({left,right,at:now});if(this.samples.length>40)this.samples.shift();
    if(this.samples.length>=REQUIRED&&now-this.samples[0].at>=700){
     const l=median(this.samples.map(s=>s.left)),r=median(this.samples.map(s=>s.right));
     if(this.samples.every(s=>s.left>=.7*l&&s.right>=.7*r&&s.left<=1.3*l&&s.right<=1.3*r)){
      this.baseline={left:l,right:r};this.collecting=false;
     }else this.samples=[];
    }
   }
   status='collecting';
  }
  if(this.baseline){
   status=!known?'unknown':left<Math.max(MIN,this.baseline.left*.55)||right<Math.max(MIN,this.baseline.right*.55)||leftBlink>=.55||rightBlink>=.55?'closed':'open';
  }
  return {status,count:Math.min(REQUIRED,this.samples.length),ready:!!this.baseline,
   left,right,leftBlink,rightBlink,leftThreshold:this.baseline?Math.max(MIN,this.baseline.left*.55):tl,rightThreshold:this.baseline?Math.max(MIN,this.baseline.right*.55):tr};
 }
}
export function eyeDebugRounded(e:EyeDebug):EyeDebug{
 const round=(n:number|null)=>n!==null&&Number.isFinite(n)?Math.round(n*1000)/1000:null;
 return {status:e.status,count:e.count,ready:e.ready,left:round(e.left),right:round(e.right),leftThreshold:round(e.leftThreshold),rightThreshold:round(e.rightThreshold),leftBlink:round(e.leftBlink),rightBlink:round(e.rightBlink)};
}
