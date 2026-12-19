import {publicEvidenceEnabled,publicEvidenceFeed} from './data.ts';
import {publicFindingSchema,type PublicFinding,type Topic} from './model.ts';
import {evidenceText} from './copy.ts';
import {discoveryText} from './discovery-copy.ts';
import {messages} from '../i18n/messages.ts';
import {countryName,countFormat} from '../services/explore.ts';
import {formatDecimal} from '../insights/summary.ts';
import type {Locale} from '../i18n/locales.ts';

export const topicMeta:Record<Topic,{category:'food'|'mobility'|'home'|'work'|'other';kind:'product'|'item'|'service'}> = {
 'food-storage':{category:'food',kind:'product'},'food-container':{category:'food',kind:'item'},
 'food-delivery':{category:'food',kind:'service'},'transport-equipment':{category:'mobility',kind:'product'},
 'local-transport':{category:'mobility',kind:'service'},'home-repair':{category:'home',kind:'service'},
 'household-supplies':{category:'home',kind:'item'},'work-equipment':{category:'work',kind:'product'},
 'skills-training':{category:'work',kind:'service'},'general-supplies':{category:'other',kind:'item'}
};
export type PublishedFilters={q:string;country:string;category:string;kind:string;period:string;sort:'recent'|'oldest'|'coverage'};
export const defaultPublishedFilters:PublishedFilters={q:'',country:'',category:'',kind:'',period:'',sort:'recent'};
export type PublishedDemand={findings:PublicFinding[];failed:boolean;enabled:boolean};

export async function loadPublishedDemand():Promise<PublishedDemand>{
 if(!publicEvidenceEnabled())return {findings:[],failed:false,enabled:false};
 try{
  const rows=await publicEvidenceFeed();
  const findings=rows.map(row=>publicFindingSchema.safeParse(row)).filter((result):result is {success:true;data:PublicFinding}=>result.success).map(result=>result.data);
  return {findings,failed:false,enabled:true};
 }catch{return {findings:[],failed:true,enabled:true};}
}
const normal=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
export function findingCategory(finding:PublicFinding){return topicMeta[finding.topic].category;}
export function findingKind(finding:PublicFinding){return topicMeta[finding.topic].kind;}
export function categoryLabel(locale:Locale,category:'food'|'mobility'|'home'|'work'|'other'){
 return category==='other'?discoveryText(locale,'otherCategory'):messages(locale)[category];
}
export function kindLabel(locale:Locale,kind:'product'|'item'|'service'){return messages(locale)[kind];}
export function filterPublishedFindings(findings:readonly PublicFinding[],filters:PublishedFilters,locale:Locale){
 const terms=normal(filters.q.trim()).split(/\s+/).filter(Boolean);
 const coverageValue=(finding:PublicFinding)=>Number(finding.coverage.split('-')[0].replace('+',''));
 return findings.filter(finding=>{
  if(filters.country&&finding.country!==filters.country)return false;
  if(filters.category&&findingCategory(finding)!==filters.category)return false;
  if(filters.kind&&findingKind(finding)!==filters.kind)return false;
  if(filters.period&&finding.windowStart!==filters.period)return false;
  if(!terms.length)return true;
  const haystack=normal([
   evidenceText(locale,finding.topic),finding.topic,countryName(locale,finding.country),finding.country,
   categoryLabel(locale,findingCategory(finding)),kindLabel(locale,findingKind(finding))
  ].join(' '));
  return terms.every(term=>haystack.includes(term));
 }).sort((a,b)=>{
  if(filters.sort==='coverage'){const diff=coverageValue(b)-coverageValue(a);if(diff)return diff;}
  const direction=filters.sort==='oldest'?1:-1;
  return direction*(a.windowStart.localeCompare(b.windowStart)||a.reviewedOn.localeCompare(b.reviewedOn)||a.id.localeCompare(b.id));
 });
}
export function periodLabel(locale:Locale,finding:PublicFinding){
 const format=new Intl.DateTimeFormat(locale,{year:'numeric',month:'short',timeZone:'UTC'});
 // The feed stores an exclusive end. Display the final covered month.
 return format.formatRange(new Date(`${finding.windowStart}T00:00:00Z`),new Date(Date.parse(`${finding.windowEnd}T00:00:00Z`)-1));
}
export function coverageLabel(locale:Locale,finding:PublicFinding){
 return countFormat(locale,Number(finding.coverage.split('-')[0].replace('+',''))) +
  (finding.coverage==='20+'?'+':`–${countFormat(locale,Number(finding.coverage.split('-')[1]))}`);
}
export function budgetBandLabel(locale:Locale,finding:PublicFinding){
 if(!finding.budget)return null;
 const low=formatDecimal(locale,String(finding.budget.bandLow),finding.budget.currency);
 const high=formatDecimal(locale,String(finding.budget.bandHigh),finding.budget.currency);
 return `${low} – ${high}`;
}
export function calculationLabel(locale:Locale,finding:PublicFinding){
 if(finding.calculation==='confirmed-cluster-country-quarter-v1')return discoveryText(locale,'methodCluster');
 if(finding.calculation==='exact-country-quarter-v1')return discoveryText(locale,'methodExact');
 return discoveryText(locale,'method');
}
export function periodOptions(findings:readonly PublicFinding[]){
 return [...new Set(findings.map(finding=>finding.windowStart))].sort((a,b)=>b.localeCompare(a));
}
