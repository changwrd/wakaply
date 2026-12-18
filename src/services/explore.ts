import {parseDecimal} from '../domain/numbers.ts';
import type {FictionalReport} from '../domain/demand.ts';
export type Filters = {query:string;location:string;category:string;type:string;sort:string};
export const defaultFilters:Filters={query:'',location:'',category:'',type:'',sort:'newest'};
const normal=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
export function searchReports(reports:FictionalReport[],f:Filters,describe:(r:FictionalReport)=>string){
 const terms=normal(f.query.trim()).split(/\s+/).filter(Boolean);
 return reports.filter(r=>{
  const text=normal(`${r.title} ${r.city} ${describe(r)} ${r.evidence.map(e=>e.text).join(' ')}`);
  return (!f.location||f.location===r.country)&&(!f.category||f.category===r.category)&&(!f.type||f.type===r.type)&&terms.every(term=>text.includes(term));
 }).sort((a,b)=>(f.sort==='signals'?b.evidence.length-a.evidence.length:0)||b.date.localeCompare(a.date));
}
export function unitPrice(price:string,offering:'single'|'bundle'){
 const total=parseDecimal(price);
 return total===null?null:total/(offering==='bundle'?3:1);
}
export const currencyFormat=(locale:string,currency:string,amount:number)=>new Intl.NumberFormat(locale,{style:'currency',currency}).format(amount);
export const countryName=(locale:string,country:string)=>new Intl.DisplayNames([locale],{type:'region'}).of(country)??country;
export const countFormat=(locale:string,count:number)=>new Intl.NumberFormat(locale).format(count);
export const dateFormat=(locale:string,date:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date));