'use client';
import {useEffect,useRef,type ReactNode} from 'react';
import {discardCompletedDraft} from './draft-completion';
type Field=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
export function DraftForm({action,draft,children,completed,initialKey}:{action:string;draft:string;children:ReactNode;completed:string;initialKey:string}){
 const form=useRef<HTMLFormElement>(null);const controls=useRef<HTMLFieldSetElement>(null);
 useEffect(()=>{
  const element=form.current;if(!element)return;
  try{
   discardCompletedDraft(draft.split('.')[2],completed);
   const raw=sessionStorage.getItem(draft);
   if(!raw){
    const field=element.elements.namedItem('key');
    if(field instanceof HTMLInputElement)field.value=initialKey;
    sessionStorage.setItem(draft,JSON.stringify({key:initialKey}));
   }
   if(raw){
    for(const [name,value] of Object.entries(JSON.parse(raw) as Record<string,unknown>)){
     const field=element.elements.namedItem(name);if(!(field instanceof HTMLInputElement||field instanceof HTMLSelectElement||field instanceof HTMLTextAreaElement)||typeof value!=='string')continue;
     if(field instanceof HTMLInputElement&&field.type==='checkbox')field.checked=value==='on';else field.value=value;
    }
   }
  }catch{}finally{controls.current?.removeAttribute('disabled');}
 },[draft,completed,initialKey]);
 function persist(){
  const element=form.current;if(!element)return;
  const values:Record<string,string>={};
  for(const node of Array.from(element.elements)){
   if(!(node instanceof HTMLInputElement||node instanceof HTMLSelectElement||node instanceof HTMLTextAreaElement))continue;
   const field=node as Field;if(!field.name||['locale','from','id','back','returnTo'].includes(field.name))continue;
   values[field.name]=field instanceof HTMLInputElement&&field.type==='checkbox'?(field.checked?'on':''):field.value;
  }
  try{sessionStorage.setItem(draft,JSON.stringify(values));}catch{}
 }
 return <form action={action} method="post" className="form-box phase-form" ref={form} onChange={persist} onSubmit={persist}><fieldset className="form-controls" ref={controls} disabled><input type="hidden" name="key" defaultValue={initialKey}/>{children}</fieldset></form>;
}
