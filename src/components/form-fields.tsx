'use client';
import {useTranslations} from 'next-intl';
import {useId} from 'react';
import type {Key} from '@/i18n/messages';
import type {Issues} from '@/validation/entries';
import type {FieldOption,LocalizedFieldOptions} from '@/services/form-options';
export function Field({name,label,value,onChange,issue,options,multiline,optional,decimal,limit}:{name:string;label:Key;value:string;onChange:(value:string)=>void;issue?:Issues[string];options?:FieldOption[];multiline?:boolean;optional?:boolean;decimal?:boolean;limit?:number}){
 const t=useTranslations(),id=useId();
 const props={id,name,value,'aria-invalid':!!issue,'aria-describedby':issue?`${id}-error`:undefined,'aria-required':!optional||undefined};
 return <div className="field"><label htmlFor={id}>{t(label)} {optional&&<span>{t('optional')}</span>}</label>{options?<select {...props} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:multiline?<textarea {...props} rows={4} maxLength={limit} onChange={e=>onChange(e.target.value)}/>:<input {...props} maxLength={limit} inputMode={decimal?'decimal':undefined} onChange={e=>onChange(e.target.value)}/>} {issue&&<p id={`${id}-error`} className="error-text">{t(issue)}</p>}</div>;
}
export function useFieldOptions(options:LocalizedFieldOptions){
 const t=useTranslations();
 return {translated:(keys:readonly Key[])=>keys.map(value=>({value,label:t(value)})),
  countryOptions:()=>[{value:'',label:t('choose')},...options.country],currencyOptions:()=>options.currency};
}