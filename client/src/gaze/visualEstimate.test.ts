import {expect,it} from 'vitest';
import {visualEstimate,visualExpired,visualAge,visualDirection} from './visualEstimate';
it('keeps stale visual-only estimate distinct from real input and expires it',()=>{
 const v=visualEstimate(null,{x:300,y:150},1219,1000,800,600)!;
 expect(v.stale).toBe(true);expect(visualAge(v,1100)).toBe(1319);expect(visualExpired(v,2200)).toBe(true);
 expect(visualEstimate(null,{x:300,y:150},6000,1000,800,600)).toBeNull();
 expect(visualEstimate(null,undefined,1219,1000,800,600)).toBeNull();
 expect(visualEstimate({x:300,y:150},undefined,40,1000,800,600)).toBeNull();
});
it('reports offscreen direction rather than clamping a fake gaze cursor',()=>{
 const v=visualEstimate({x:1000,y:-30},undefined,40,1000,800,600)!;
 expect(v.point).toEqual({x:1000,y:-30});expect(v.stale).toBe(false);
 expect(visualDirection(v.point,800,600)).toBe('Взгляд за пределами экрана: справа и сверху');
 expect(visualEstimate(null,{x:NaN,y:30},1000,1000,800,600)).toBeNull();
});
