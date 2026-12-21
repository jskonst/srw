import {it,expect} from 'vitest';
import {GazeRecorder,normalized,type Capabilities} from './recorder';
const caps:Capabilities={browser:'Chrome 100',secure:true,mediaDevices:true,worker:true,wasm:true,offscreenCanvas:true,webgl2Api:true};
const e={kind:'sample' as const,engine:'webgazer' as const,mode:'calibrating' as const,signal:'estimate' as const,raw:{x:.5,y:.6},filtered:{x:.5,y:.6},intervalMs:20,target:2,targetSamples:3,targetRecords:2};
it('recording is opt-in and exports only stopped relative timestamped data',()=>{
 const r=new GazeRecorder();
 r.add(100,e);expect(r.serialize(100)).toBeNull();
 expect(r.start(5000,caps)).toBe(true);
 r.add(5100,e);r.add(5099,e);
 expect(r.serialize(5200)).toBeNull();
 r.stop(5300);
 const j=JSON.parse(r.serialize(5400)!);
 expect(j.events.map((v:{tMs:number})=>v.tMs)).toEqual([100,100]);
 expect(j.status.elapsedMs).toBe(300);
 expect(j.events[0].raw).toEqual({x:.5,y:.6});
 expect(r.start(5500,caps)).toBe(false);r.clear();expect(r.serialize(6000)).toBeNull();
});
it('enforces count and duration bounds, and no invalid coordinates',()=>{
 const r=new GazeRecorder(1000,2);r.start(0,caps);
 r.add(1,e);r.add(2,e);r.add(3,e);
 expect(r.status(4)).toMatchObject({active:false,count:2,reason:'record-limit'});
 const t=new GazeRecorder(1000,100);t.start(0,caps);t.add(1000,e);
 expect(t.status(1200)).toMatchObject({active:false,count:0,reason:'duration-limit',elapsedMs:1000});
 expect(normalized({x:5,y:7},10,10)).toEqual({x:.5,y:.7});
 expect(normalized({x:Infinity,y:0},10,10)).toBeNull();
 expect(normalized({x:100,y:0},10,10)).toBeNull();
});
