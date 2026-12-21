import type { Point } from './dwell';
export type Pair={raw:Point;target:Point};
export type Affine={x:[number,number,number];y:[number,number,number]};
const finite=(p:Point)=>Number.isFinite(p.x)&&Number.isFinite(p.y);
export function median(values:number[]):number {
 const sorted=[...values].sort((a,b)=>a-b);
 const mid=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}
export function representative(points:Point[]):Point {
 if(!points.length||points.some(p=>!finite(p)))throw new Error('Нет стабильных данных взгляда');
 return {x:median(points.map(p=>p.x)),y:median(points.map(p=>p.y))};
}
function solve3(matrix:number[][],rhs:number[]):[number,number,number]{
 const a=matrix.map((row,i)=>[...row,rhs[i]]);
 for(let i=0;i<3;i++){
  let pivot=i;for(let j=i+1;j<3;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j;
  if(Math.abs(a[pivot][i])<1e-8)throw new Error('Недостаточно разнообразные точки взгляда');
  [a[i],a[pivot]]=[a[pivot],a[i]];
  const div=a[i][i];for(let k=i;k<4;k++)a[i][k]/=div;
  for(let j=0;j<3;j++)if(j!==i){const ratio=a[j][i];for(let k=i;k<4;k++)a[j][k]-=ratio*a[i][k];}
 }
 return [a[0][3],a[1][3],a[2][3]];
}
// Inputs and targets are viewport-normalized. Reject collapsed/collinear data;
// independent validation is still required before activation.
export function fitAffine(pairs:Pair[]):Affine{
 if(pairs.length!==9||pairs.some(p=>!finite(p.raw)||!finite(p.target)))throw new Error('Нужны девять точек калибровки');
 const n=pairs.length, mx=pairs.reduce((s,p)=>s+p.raw.x,0)/n,my=pairs.reduce((s,p)=>s+p.raw.y,0)/n;
 let vx=0,vy=0,cov=0;
 for(const {raw} of pairs){const x=raw.x-mx,y=raw.y-my;vx+=x*x;vy+=y*y;cov+=x*y;}
 if(vx/n<.0002||vy/n<.0002||vx*vy-cov*cov<.02*vx*vy)throw new Error('Оценки взгляда почти одинаковы. Повторите калибровку.');
 const m=Array.from({length:3},()=>[0,0,0]), bx=[0,0,0],by=[0,0,0];
 for(const {raw,target} of pairs){
  const v=[raw.x,raw.y,1];
  for(let i=0;i<3;i++){for(let j=0;j<3;j++)m[i][j]+=v[i]*v[j];bx[i]+=v[i]*target.x;by[i]+=v[i]*target.y;}
 }
 // Small ridge on the two slopes prevents extreme corrections of noisy data.
 m[0][0]+=.0001;m[1][1]+=.0001;
 const result={x:solve3(m,bx),y:solve3(m,by)};
 if([...result.x,...result.y].some(v=>!Number.isFinite(v)||Math.abs(v)>12))throw new Error('Слишком нестабильная калибровка');
 return result;
}
export function applyAffine(a:Affine,p:Point):Point {
 return {x:a.x[0]*p.x+a.x[1]*p.y+a.x[2],y:a.y[0]*p.x+a.y[1]*p.y+a.y[2]};
}
