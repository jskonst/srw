import {it,expect} from 'vitest';
import {SignalMonitor,signalText} from './diagnostic';
it('measures signal availability and marks old samples stale, not as confidence',()=>{
 const m=new SignalMonitor();
 expect(m.snapshot(0).signal).toBe('waiting');
 m.add(100,'estimate',true);m.add(200,'no-face',false);
 expect(m.snapshot(210)).toMatchObject({signal:'no-face',fps:2,valid:1,total:2});
 expect(m.snapshot(1000).signal).toBe('stale');
 expect(m.snapshot(1300).fps).toBe(0);
 expect(signalText('no-face')).toContain('Лицо');
});
