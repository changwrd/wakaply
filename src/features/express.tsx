'use client';
import {useRef,useState} from 'react';
import {parseDecimal} from '@/domain/numbers';
import {useLocale,useTranslations} from 'next-intl';
import {CheckCircle2,LockKeyhole} from 'lucide-react';
import {Field,useFieldOptions} from '@/components/form-fields';
import type {LocalizedFieldOptions} from '@/services/form-options';
import {needBasics,needDetails,needSchema,storedNeeds,initialNeed,issuesOf,kinds,urgencies,preferences,type Need,type Issues} from '@/validation/entries';
import {DRAFT_KEY,NEEDS_KEY,localRepository,stamp} from '@/storage/local';
import {useDraft} from '@/storage/use-draft';
import {NeedLog} from './need-log';
import {countryName,currencyFormat,countFormat} from '@/services/explore';
const initial={step:0,data:initialNeed};
function decode(text:string){const v=JSON.parse(text);const data={...initialNeed};for(const key of Object.keys(data) as (keyof Need)[]){if(typeof v?.data?.[key]==='string')Object.assign(data,{[key]:v.data[key]});}
 return {step:v.step===1||v.step===2?v.step:0,data};}
export function Express({options}:{options:LocalizedFieldOptions}){
 const t=useTranslations(),locale=useLocale(),opt=useFieldOptions(options),heading=useRef<HTMLHeadingElement>(null),form=useRef<HTMLFormElement>(null);
 const [draft,set,clear,ready]=useDraft(DRAFT_KEY,initial,decode),[errors,setErrors]=useState<Issues>({}),[saved,setSaved]=useState(false),[storageError,setStorageError]=useState(false);
 const [revision,setRevision]=useState(0); const {step,data}=draft;const labels=['needStep','details','preview'] as const;
 const focusHeading=()=>requestAnimationFrame(()=>heading.current?.focus());
 const go=(next:number)=>{set({...draft,step:next});setErrors({});focusHeading();};
 const change=<K extends keyof Need,>(key:K,value:string)=>{set({...draft,data:{...data,[key]:value}});setErrors({...errors,[key]:undefined});};
 const props=(name:keyof Need)=>({name,value:data[name],onChange:(value:string)=>change(name,value),issue:errors[name]});
 const handle=()=>{
  setStorageError(false);
  if(step<2){const result=(step===0?needBasics:needDetails).safeParse(data);if(result.success){go(step+1);return;}const found=issuesOf(result.error);setErrors(found);requestAnimationFrame(()=>form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());return;}
  const result=needSchema.safeParse(data);if(!result.success){const found=issuesOf(result.error);set({...draft,step:needBasics.safeParse(data).success?1:0});setErrors(found);requestAnimationFrame(()=>form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());return;}
  try{localRepository(localStorage,NEEDS_KEY,v=>storedNeeds.parse(v)).add(stamp(result.data));clear();setRevision(v=>v+1);setSaved(true);focusHeading();}catch{setStorageError(true);}
 };
 return <section className="wrap page-section form-page"><p className="kicker marker">{t('requests')}</p><h1>{t('express')}</h1><div className="notice"><LockKeyhole size={18} aria-hidden="true"/><p>{t('local')}</p></div>
 {saved?<div className="form-box confirmation" role="status"><CheckCircle2 size={36} aria-hidden="true"/><h2 ref={heading} tabIndex={-1}>{t('saved')}</h2><button type="button" className="button secondary" onClick={()=>{setSaved(false);focusHeading();}}>{t('again')}</button></div>:<><ol className="stepper">{labels.map((label,i)=><li key={label} aria-current={step===i?'step':undefined}><span>{countFormat(locale,i+1)}</span>{t(label)}</li>)}</ol>
 <form className="form-box" noValidate ref={form} aria-busy={!ready} onSubmit={e=>{e.preventDefault();handle();}}><h2 ref={heading} tabIndex={-1}>{t(labels[step])}</h2>
 <fieldset className="form-controls" disabled={!ready}>
 {step===0&&<><Field {...props('description')} label="description" multiline limit={600}/><div className="form-grid"><Field {...props('type')} label="type" options={opt.translated(kinds)}/><Field {...props('country')} label="country" options={opt.countryOptions()}/></div><Field {...props('city')} label="city" limit={120}/></>}
 {step===1&&<><div className="form-grid"><Field {...props('quantity')} label="quantity" decimal optional limit={15}/><Field {...props('budget')} label="budget" decimal optional limit={15}/><Field {...props('currency')} label="currency" options={opt.currencyOptions()}/><Field {...props('urgency')} label="urgency" options={opt.translated(urgencies)}/></div><Field {...props('additional')} label="additional" multiline optional limit={900}/><Field {...props('sharing')} label="sharing" options={opt.translated(preferences)}/></>}
 {step===2&&<dl className="preview">{([
 ['description',data.description],['type',t(data.type)],['country',countryName(locale,data.country)],['city',data.city],['quantity',data.quantity?countFormat(locale,(parseDecimal(data.quantity)??0)):'—'],['budget',data.budget?currencyFormat(locale,data.currency,(parseDecimal(data.budget)??0)):'—'],['currency',data.currency],['urgency',t(data.urgency)],['additional',data.additional||'—'],['sharing',t(data.sharing)]
 ] as const).map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}</dl>}
 {storageError&&<p className="error-text" role="alert">{t('storageError')}</p>}
 <div className="actions form-actions">{step>0&&<button type="button" className="button secondary" onClick={()=>go(step-1)}>{t(step===2?'edit':'back')}</button>}{step===2&&<button type="button" className="text-link" onClick={()=>go(0)}>{t('edit')}: {t('needStep')}</button>}<button className="button primary" type="submit">{t(step===2?'save':'next')}</button></div></fieldset></form></>}
 <NeedLog revision={revision}/></section>;
}