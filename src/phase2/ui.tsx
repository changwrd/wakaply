import type {ReactNode} from 'react';
import {countries,currencies} from '@/domain/places';
import {countryName} from '@/services/explore';
import {languages,locales,type Locale} from '@/i18n/locales';
import {textFor,type P2Key} from './copy';
import {authMode} from './auth';
export type Search=Record<string,string|string[]|undefined>;
export const param=(search:Search,key:string)=>typeof search[key]==='string'?search[key]:' ';
export const plain=(value:unknown)=>value===null||value===undefined?'':String(value);
export const isOn=(v:unknown)=>v===true;
export function FormMeta({locale,from}:{locale:Locale;from:string}){return <><input type="hidden" name="locale" value={locale}/><input type="hidden" name="from" value={from}/></>}
export function Field({name,label,value='',type='text',optional=false,max=600,minLength,children,area=false,autocomplete}:{name:string;label:string;value?:string;type?:string;optional?:boolean;max?:number;minLength?:number;children?:ReactNode;area?:boolean;autocomplete?:string}){
 return <label className="phase-field">{label}{children?<select name={name} defaultValue={value} required={!optional}>{children}</select>:area?
 <textarea name={name} defaultValue={value} rows={3} required={!optional} maxLength={max} minLength={minLength}/>:<input name={name} defaultValue={value} type={type} required={!optional} maxLength={max} minLength={minLength} autoComplete={autocomplete} inputMode={name==='quantity'||name==='budget'?'decimal':undefined}/>}</label>;
}
export function Check({name,label,initial=false,required=false}:{name:string;label:string;initial?:boolean;required?:boolean}){return <label className="phase-check"><input type="checkbox" name={name} defaultChecked={initial} required={required}/>{label}</label>}
export function Note({locale,state}:{locale:Locale;state:string}){
 const clean=['done','mailNotice','invalid','forbidden','lastOwner','expired','authFailed','verificationNeeded','rateLimited','unavailable','consentRequired','noContact','chooseOrg','googleFailed','googleCancelled','googleUnavailable'];
 if(!clean.includes(state))return null;return <p className="notice" role={state==='done'||state==='mailNotice'?'status':'alert'}>{textFor(locale)(state as P2Key)}</p>;
}
export function ModeNote({locale}:{locale:Locale}){const mode=authMode();return mode!=='supabase'?<p className="notice">{textFor(locale)(mode==='test'?'testMode':'unavailable')}</p>:null;}
export function RegionOptions({locale,all=false}:{locale:Locale;all?:boolean}){const t=textFor(locale);return <><option value="">{t(all?'all':'choose')}</option>{countries.map(code=>[code,countryName(locale,code)] as const).sort((a,b)=>a[1].localeCompare(b[1],locale)).map(([code,label])=><option key={code} value={code}>{label}</option>)}</>}
export function LocaleOptions(){return locales.map((code,i)=><option key={code} value={code} lang={code}>{languages[i]}</option>);}
export function CurrencyOptions({locale}:{locale:Locale}){const names=new Intl.DisplayNames([locale],{type:'currency'});return currencies.map(code=><option key={code} value={code}>{code} — {names.of(code)}</option>);}
export function Button({children,primary=false}:{children:ReactNode;primary?:boolean}){return <button type="submit" className={`button ${primary?'primary':'secondary'}`}>{children}</button>}