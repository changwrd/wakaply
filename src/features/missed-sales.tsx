'use client';
import {useEffect,useRef,useState} from 'react';
import {parseDecimal} from '@/domain/numbers';
import {useLocale,useTranslations} from 'next-intl';
import {ClipboardList,LockKeyhole,Trash2} from 'lucide-react';
import {Field,useFieldOptions} from '@/components/form-fields';
import type {LocalizedFieldOptions} from '@/services/form-options';
import {initialSale,saleSchema,storedSales,urgencies,issuesOf,type Sale,type Issues} from '@/validation/entries';
import {SALES_KEY,SALE_DRAFT_KEY,localRepository,stamp} from '@/storage/local';
import {useDraft} from '@/storage/use-draft';
import {countFormat,currencyFormat,dateFormat} from '@/services/explore';
const repository=()=>localRepository(localStorage,SALES_KEY,v=>storedSales.parse(v));
type Row=ReturnType<typeof repository> extends {list(): (infer T)[]}?T:never;
function decode(raw:string){const value=JSON.parse(raw),data={...initialSale};for(const key of Object.keys(data) as (keyof Sale)[]){if(typeof value?.[key]==='string')Object.assign(data,{[key]:value[key]});}return data;}
export function MissedSales({options}:{options:LocalizedFieldOptions}){
 const t=useTranslations(),locale=useLocale(),opt=useFieldOptions(options),form=useRef<HTMLFormElement>(null);
 const [data,set,clear,ready]=useDraft(SALE_DRAFT_KEY,initialSale,decode),[rows,setRows]=useState<Row[]|null>(null),[errors,setErrors]=useState<Issues>({}),[status,setStatus]=useState<'saved'|'deleted'|'storageError'|'storageRead'|null>(null);
 useEffect(()=>{let mounted=true;queueMicrotask(()=>{if(mounted){try{setRows(repository().list());}catch{setStatus('storageRead');setRows([]);}}});return ()=>{mounted=false;};},[]);
 const props=(name:keyof Sale)=>({name,value:data[name],issue:errors[name],onChange:(value:string)=>{set({...data,[name]:value});setErrors({...errors,[name]:undefined});}});
 const submit=()=>{setStatus(null);const result=saleSchema.safeParse(data);if(!result.success){setErrors(issuesOf(result.error));requestAnimationFrame(()=>form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());return;}try{setRows(repository().add(stamp(result.data)));clear();setStatus('saved');}catch{setStatus('storageError');}};
 const remove=(id:string)=>{try{setRows(repository().remove(id));setStatus('deleted');}catch{setStatus('storageRead');}};
 return <div className="business-tool"><form ref={form} className="form-box" noValidate aria-busy={!ready} onSubmit={e=>{e.preventDefault();submit();}}><p className="kicker marker">{t('demo')}</p><h2>{t('missed')}</h2><div className="notice"><LockKeyhole size={18} aria-hidden="true"/><p>{t('local')}</p></div><fieldset className="form-controls" disabled={!ready}><Field {...props('requested')} label="requested" limit={160}/><Field {...props('reason')} label="reason" multiline limit={300}/><Field {...props('city')} label="city" limit={120}/><div className="form-grid"><Field {...props('quantity')} label="quantity" optional decimal limit={15}/><Field {...props('budget')} label="budget" optional decimal limit={15}/><Field {...props('currency')} label="currency" options={opt.currencyOptions()}/><Field {...props('urgency')} label="urgency" options={opt.translated(urgencies)}/></div><button type="submit" className="button primary">{t('save')}</button></fieldset></form>
 <section className="local-log" aria-labelledby="log-title"><ClipboardList size={25} aria-hidden="true"/><h2 id="log-title">{t('log')}</h2>{status&&<p role={status.startsWith('storage')?'alert':'status'} className={status.startsWith('storage')?'error-text':'notice'}>{t(status)}</p>}{rows===null?<p role="status">{t('loading')}</p>:rows.length===0?<p className="log-empty">{t('noEntries')}</p>:<ul>{rows.map(row=><li key={row.id}><header><h3>{row.requested}</h3><button className="text-link" type="button" onClick={()=>remove(row.id)} aria-label={`${t('del')}: ${row.requested}`}><Trash2 size={16} aria-hidden="true"/>{t('del')}</button></header><p>{row.reason}</p><small>{row.city} · {t(row.urgency)} · <time dateTime={row.createdAt}>{dateFormat(locale,row.createdAt)}</time></small>{row.quantity&&<p>{t('quantity')}: {countFormat(locale,(parseDecimal(row.quantity)??0))}</p>}{row.budget&&<p>{t('budget')}: {currencyFormat(locale,row.currency,(parseDecimal(row.budget)??0))}</p>}</li>)}</ul>}</section></div>;
}