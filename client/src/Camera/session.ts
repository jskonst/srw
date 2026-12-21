import type { Point } from '../gaze/dwell';
export type EngineId='webgazer'|'webeyetrack';
export interface GazeSession {
  readonly rawTraining?:boolean;
  start(onSample:(point:Point|null)=>void,onFailure?:(message:string)=>void):Promise<boolean>;
  record(point:Point):void;
  clear():Promise<void>;
  stop():void;
  completeTarget?(target:Point,samples:Point[],index:number,width:number,height:number):void;
}
