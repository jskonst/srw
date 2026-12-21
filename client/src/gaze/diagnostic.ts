import type {Signal} from '../Camera/session';
export type SignalSnapshot={signal:Signal;fps:number;valid:number;total:number;age:number|null};
export const initialSignal:SignalSnapshot={signal:'waiting',fps:0,valid:0,total:0,age:null};
export class SignalMonitor{
 private events:{at:number;valid:boolean}[]=[];
 private last:number|null=null;
 private signal:Signal='waiting';
 add(now:number,signal:Signal,valid:boolean){
  this.last=now;this.signal=signal;this.events.push({at:now,valid});
  this.events=this.events.filter(e=>now-e.at<=1000);
  if(this.events.length>120)this.events=this.events.slice(-120);
 }
 snapshot(now:number):SignalSnapshot{
  const events=this.events.filter(e=>now-e.at<=1000);
  this.events=events;
  const age=this.last===null?null:Math.max(0,now-this.last);
  return {signal:age!==null&&age>650?'stale':this.signal,age,fps:events.length,valid:events.filter(e=>e.valid).length,total:events.length};
 }
}
export function signalText(signal:Signal):string{
 switch(signal){
  case 'estimate': return 'Координата найдена';
  case 'no-face': return 'Лицо не найдено. Поместите лицо в кадр.';
  case 'eye-setup': return 'Настройте открытие глаз: смотрите естественно на экран.';
  case 'eyes-unknown': return 'Не удалось измерить оба глаза. Проверьте освещение, расстояние и положение лица.';
  case 'eyes-closed': return 'Глаза закрыты или не видны.';
  case 'no-estimate': return 'Нет координаты: лицо/глаза не найдены или модель ещё обучается.';
  case 'stale': return 'Нет свежих измерений. Проверьте освещение, расположение и скорость камеры.';
  case 'processing-error': return 'Ошибка обработки кадра. Попробуйте другой движок.';
  case 'out-of-screen': return 'Оценка за пределами экрана. Курсор скрыт.';
  case 'waiting': return 'Ожидание первого измерения.';
 }
}
