'use client';
import {useState,type ReactNode} from 'react';
export function AnalysisForm({children,ready,running}:{children:ReactNode;ready:string;running:string}){
 const [pending,setPending]=useState(false);
 return <form action="/api/wakaply/insight-analyze" method="post" className="phase-form" aria-busy={pending}
  onSubmit={event=>{if(pending)event.preventDefault();else setPending(true);}}>
  {children}<button type="submit" className="button primary" disabled={pending}>{ready}</button>
  <span role="status">{pending?running:''}</span>
 </form>;
}
