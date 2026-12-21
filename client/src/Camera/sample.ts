import type {Point} from '../gaze/dwell';
import type {Signal} from './session';
/** No coordinate in an invalid or visual-only sample may enter calibration or dwell. */
export type InputSample={kind:'estimate';point:Point;signal:'estimate'}|{kind:'invalid';point:null;signal:Exclude<Signal,'estimate'>};
export function inputSample(point:Point|null,signal:Signal,latencyMs?:number):InputSample{
 if(latencyMs!==undefined&&(!Number.isFinite(latencyMs)||latencyMs<0||latencyMs>650))return {kind:'invalid',point:null,signal:'stale'};
 if(signal!=='estimate')return {kind:'invalid',point:null,signal};
 if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return {kind:'invalid',point:null,signal:'no-estimate'};
 return {kind:'estimate',point,signal:'estimate'};
}
