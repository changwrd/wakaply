'use client';
import {useEffect,useState} from 'react';
import {NEEDS_KEY,SALES_KEY} from '@/storage/local';
import {storedNeeds,storedSales} from '@/validation/entries';
import {countries} from '@/domain/places';
import {countryName,dateFormat,currencyFormat,countFormat} from '@/services/explore';
import {parseDecimal} from '@/domain/numbers';
import {locales,languages,type Locale} from '@/i18n/locales';
import {textFor} from './copy';

type LocalEntry={id:string;description:string;kind:string;country:string;location:string;date:string;quantity:string;budget:string;currency:string;urgency:'soon'|'month'|'flexible';reason:string;key:string};
async function deviceKey(group:string,id:string){
 const value=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`wakaply-device-v1\0${group}\0${id}`));
 const h=Array.from(new Uint8Array(value),v=>v.toString(16).padStart(2,'0')).join('');
 return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
}
export function DeviceImport({locale,org='',existing}:{locale:Locale;org?:string;existing:string[]}){
 const t=textFor(locale),[entries,setEntries]=useState<LocalEntry[]|null>(null),[error,setError]=useState(false),[open,setOpen]=useState(false);
 useEffect(()=>{
  if(!open)return;let alive=true;
  async function load(){
   try{
    const data:Omit<LocalEntry,'key'>[]=org?storedSales.parse(JSON.parse(localStorage.getItem(SALES_KEY)??'[]')).map(row=>({...row,description:row.requested,kind:'product',country:'',location:row.city,date:row.createdAt.slice(0,10)})):
     storedNeeds.parse(JSON.parse(localStorage.getItem(NEEDS_KEY)??'[]')).map(row=>({...row,kind:row.type,location:row.city,reason:'',date:row.createdAt.slice(0,10)}));
    const prepared=await Promise.all(data.map(async row=>({...row,key:await deviceKey(org||'need',row.id)})));
    if(alive){setError(false);setEntries(prepared);}
   }catch{if(alive){setError(true);setEntries([]);}}
  }
  void load();return ()=>{alive=false;};
 },[open,org]);
 return <details className="form-box device-import" onToggle={e=>setOpen(e.currentTarget.open)}><summary>{t('importLocal')}</summary><p>{t('importNote')}</p>
 {error&&<p role="alert">{t('storageRead')}</p>}{open&&!error&&entries===null&&<p role="status">{t('loading')}</p>}{!error&&entries?.length===0&&<p>{t('noEntries')}</p>}
 {entries?.map(row=>{
  const imported=existing.includes(row.key),date=dateFormat(locale,row.date);
  const fields={locale,from:org?'business':'requests',localId:row.id,description:row.description,location:row.location,
   quantity:row.quantity,budget:row.budget,currency:row.currency,urgency:row.urgency,budgetUnit:'total',organization:org,...(org?{reason:row.reason,date:row.date}:{country:row.country,kind:row.kind})};
  return <details className="phase-import-row" key={row.id}><summary>{row.description}</summary>
   <p>{row.location}{row.country?`, ${countryName(locale,row.country)}`:''} · {date}</p>{row.reason&&<p>{row.reason}</p>}
   {row.quantity&&<p>{t('quantity')}: {countFormat(locale,parseDecimal(row.quantity)??0)}</p>}
   {row.budget&&<p>{t('budget')}: {currencyFormat(locale,row.currency,parseDecimal(row.budget)??0)}</p>}
   {imported?<p role="status">{t('duplicate')}</p>:<form action={`/api/wakaply/${org?'sale-import':'signal-import'}`} method="post" className="phase-form">
    {Object.entries(fields).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
    {org&&<><label className="phase-field">{t('country')}<select name="country" required defaultValue=""><option value="">{t('choose')}</option>{countries.map(code=><option key={code} value={code}>{countryName(locale,code)}</option>)}</select></label>
     <label className="phase-field">{t('type')}<select name="kind"><option value="product">{t('product')}</option><option value="service">{t('service')}</option></select></label></>}
    <label className="phase-field">{t('category')}<select name="category" defaultValue="other">{(['other','food','mobility','home','work'] as const).map(v=><option key={v} value={v}>{t(v)}</option>)}</select></label>
    <label className="phase-field">{t('languageOriginal')}<select name="language" defaultValue={locale}>{locales.map((v,i)=><option key={v} value={v}>{languages[i]}</option>)}</select></label>
    <label className="phase-check"><input name="importConsent" type="checkbox" required/>{t('importConsent')}</label>
    {org&&<label className="phase-check"><input name="anonymized" type="checkbox"/>{t('anonymized')}</label>}
    <button className="button secondary" type="submit">{t('confirm')}</button>
   </form>}</details>;
 })}
 </details>;
}