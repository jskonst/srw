import type {ResearchComparison,ResearchState} from '../gaze/binocular';
export const researchText:Record<ResearchState,string>={
 collecting:'Сбор девяти обучающих точек',
 ready:'Две карты настроены; объединение при согласии оценок',
 'insufficient-geometry':'Недостаточно видимых ориентиров обоих глаз для эксперимента',
 'unstable-fit':'Не удалось надёжно настроить обе карты'
};
export function ResearchReport({metrics}:{metrics:ResearchComparison[]}){
 const methods=[['baseline','Базовая CNN'],['left','Левый глаз'],['right','Правый глаз'],['fused','Объединение'],['hybrid','CNN + движение глаз']] as const;
 return <section className="research-report" aria-label="Сравнение методов взгляда">
 <strong>Эксперимент · {metrics.length}/4 независимых точек</strong>
 <p>Одинаковые принятые базовой моделью кадры; пропуски и выходы за экран считаются ошибками. Не управляет карточками.</p>
 {methods.map(([key,label])=>{
  const rows=metrics.map(m=>m[key]).filter((m):m is NonNullable<typeof m>=>!!m),count=rows.reduce((s,m)=>s+m.count,0),available=rows.reduce((s,m)=>s+m.available,0);
  return <div key={key} data-method={key}><b>{label}:</b> {rows.filter(m=>m.pass).length}/{metrics.length} точек · доступно {available}/{count} · ошибки точек {rows.map(m=>m.medianPx===null?'—':Math.round(m.medianPx)+' px').join(' / ')} · в допуске {rows.map(m=>Math.round(m.within18Pct)+'%').join(' / ')}</div>;
 })}
 <small>Показатель каждой точки — медианная ошибка; пороги те же, что у базовой проверки. Экспериментальная оценка не используется для выбора. Кандидат CNN + движение глаз использует абсолютную CNN и только относительные изменения согласованной пары.</small>
 </section>;
}

