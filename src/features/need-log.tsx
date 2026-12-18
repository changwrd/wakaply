'use client';
import {useEffect,useState} from 'react';
import {useLocale,useTranslations} from 'next-intl';
import {localRepository,NEEDS_KEY} from '@/storage/local';
import {storedNeeds} from '@/validation/entries';
import {countryName,dateFormat} from '@/services/explore';
const repo=()=>localRepository(localStorage,NEEDS_KEY,v=>storedNeeds.parse(v));
type Row=ReturnType<ReturnType<typeof repo>['list']>[number];
export function NeedLog({revision}:{revision:number}){
 const t=useTranslations(),locale=useLocale(),[rows,setRows]=useState<Row[]|null>(null),[status,setStatus]=useState<'deleted'|'storageRead'|null>(null);
 useEffect(()=>{let active=true;queueMicrotask(()=>{if(!active)return;try{setRows(repo().list());}catch{setStatus('storageRead');setRows([]);}});return ()=>{active=false;};},[revision]);
 return <details className="local-log need-log"><summary>{t('needLog')}</summary>
 {status&&<p role={status==='deleted'?'status':'alert'} className={status==='deleted'?'notice':'error-text'}>{t(status)}</p>}
 {rows===null?<p role="status">{t('loading')}</p>:rows.length===0?<p>{t('noEntries')}</p>:<ul>{rows.map(row=><li key={row.id}><header><h3>{row.description}</h3><button className="text-link" type="button" aria-label={`${t('del')}: ${row.description}`} onClick={()=>{try{setRows(repo().remove(row.id));setStatus('deleted');}catch{setStatus('storageRead');}}}>{t('del')}</button></header><p>{row.city}, {countryName(locale,row.country)} · {t(row.type)}</p><small>{t(row.sharing)} · <time dateTime={row.createdAt}>{dateFormat(locale,row.createdAt)}</time></small></li>)}</ul>}
 </details>;
}