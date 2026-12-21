import type { CSSProperties } from 'react';
export type Card = {id:string; label:string; phrase:string; icon:string};
export default function ActionCard({card,progress,active,onClick}:{card:Card;progress:number;active:boolean;onClick:()=>void}) {
  return <button type="button" className={'action-card'+(active?' fixating':'')} data-gaze-id={card.id}
    onClick={onClick} style={{'--progress':progress} as CSSProperties}>
    <span className="card-icon" aria-hidden="true">{card.icon}</span>
    <span>{card.label}</span>
    <span className="gaze-progress" aria-hidden="true" />
  </button>;
}
