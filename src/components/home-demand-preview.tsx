'use client';

import {useState} from 'react';
import type {FictionalReport} from '@/domain/demand';
import {Link} from '@/i18n/routing';
import {Simulator} from '@/features/simulator';
import {OutArrow} from './icons';

export type PreviewScenario={id:string;title:string;need:string;city:string;countryLabel:string;statements:readonly string[];
 budgetText:string;report:FictionalReport;href:string};
export function HomeDemandPreview({scenarios,labels}:{
 scenarios:readonly PreviewScenario[];
 labels:{scenario:string;statements:string;need:string;geography:string;budget:string;limitations:string;potential:string;viewReport:string;evidenceLimit:string};
}){
 const [selected,setSelected]=useState(0),scenario=scenarios[selected];
 return <div className="home-preview">
  <div className="home-filter" role="group" aria-label={labels.scenario}>
   {scenarios.map((item,index)=><button key={item.id} type="button" aria-pressed={index===selected}
    onClick={()=>setSelected(index)}>{item.title}</button>)}
  </div>
  <div className="home-preview-grid">
   <article className="home-preview-story">
    <h3>{scenario.title}</h3>
    <section><h4>{labels.statements}</h4><ul className="home-statements">{scenario.statements.map((statement,index)=>
     <li key={index}><span aria-hidden="true">“</span>{statement}<span aria-hidden="true">”</span></li>)}</ul></section>
    <dl className="home-preview-facts">
     <div><dt>{labels.need}</dt><dd>{scenario.need}</dd></div>
     <div><dt>{labels.geography}</dt><dd>{scenario.city}, {scenario.countryLabel}</dd></div>
     <div id="report-budget"><dt>{labels.budget}</dt><dd>{scenario.budgetText}</dd></div>
     <div><dt>{labels.limitations}</dt><dd>{labels.evidenceLimit}</dd></div>
     <div><dt>{labels.potential}</dt><dd>{scenario.title}</dd></div>
    </dl>
    <Link href={scenario.href} className="text-link">{labels.viewReport} <OutArrow/></Link>
   </article>
   <div className="home-preview-simulator" key={scenario.id}><Simulator report={scenario.report}/></div>
  </div>
 </div>;
}
