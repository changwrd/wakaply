'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {AudioLines, Snowflake, Quote} from 'lucide-react';

export function EvidenceMap({statements,solution,compact=false}:{statements:string[];solution:string;compact?:boolean}) {
 const t=useTranslations();
 const [active,setActive]=useState<number|null>(null);

 return <figure className="evidence-map">
  <figcaption><span className="figure-id"><AudioLines size={17} aria-hidden="true"/>{t('signal')}</span><span className="tag"><i/>{t(compact?'illustrative':'demo')}</span></figcaption>
  <div className="map-body">
   <div className="map-signals">
    {statements.map((text,i)=><button type="button" key={i} aria-pressed={active===i} onClick={()=>setActive(current=>current===i?null:i)}>
     <Quote size={14} aria-hidden="true"/><span>{text}</span>
    </button>)}
   </div>
   <svg className="map-lines" viewBox="0 0 100 256" preserveAspectRatio="none" aria-hidden="true">
    {statements.map((_,i)=>{
     const y=256*(i+.5)/statements.length;
     const d=`M 0 ${y} C 42 ${y}, 39 128, 78 128`;
     return <path key={i} className={`map-track${active===i?' active':''}`} d={d}/>;
    })}
    <path className={`map-track map-trunk${active!==null?' active':''}`} d="M 78 128 H 100"/>
    {compact&&active===null&&statements.map((_,i)=>{
     const y=256*(i+.5)/statements.length;
     return <path key={i} className={`map-pulse pulse-${i}`} d={`M 0 ${y} C 42 ${y}, 39 128, 78 128 H 100`} pathLength="100"/>;
    })}
    {active!==null&&<path key={active} className="map-pulse on-selection" d={`M 0 ${256*(active+.5)/statements.length} C 42 ${256*(active+.5)/statements.length}, 39 128, 78 128 H 100`} pathLength="100"/>}
    <path className="map-arrow" d="m 92 124 7 4 -7 4"/>
   </svg>
   <div className="map-solution"><span className="solution-icon">{compact?<Snowflake size={22} aria-hidden="true"/>:<AudioLines size={22} aria-hidden="true"/>}</span><span className="kicker">{t('potential')}</span><strong>{solution}</strong></div>
  </div>
 </figure>;
}