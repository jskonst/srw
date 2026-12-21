import type { Point } from '../gaze/dwell';
export type EngineId='webgazer'|'webeyetrack';
export type Signal='estimate'|'no-estimate'|'no-face'|'eyes-closed'|'stale'|'processing-error'|'out-of-screen'|'waiting';
export interface GazeSession {
  readonly rawTraining?:boolean;
  readonly calibrationRecordLimit?:number;
  start(onSample:(point:Point|null,signal?:Signal)=>void,onFailure?:(message:string)=>void):Promise<boolean>;
  record(point:Point):boolean|void;
  clear():Promise<void>;
  stop():void;
  getStream():MediaStream|null;
  completeTarget?(target:Point,samples:Point[],index:number,width:number,height:number):void;
}
