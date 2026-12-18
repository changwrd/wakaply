import {z} from 'zod';
import {exactEquivalent,normalize,type Source} from '../matching/domain.ts';
import {locales} from '../i18n/locales.ts';

export const purposes=['store','preserve','transport','repair','power','clean','protect','learn','package','prepare'] as const;
export const features=['unspecified','portable','rechargeable','mains','manual','reusable','delivery','on_site','outdoor','indoor'] as const;
export const relationshipStates=['suggested','confirmed','related','dismissed','insufficient'] as const;
export const purposeSchema=z.enum(purposes),featureSchema=z.enum(features);
export const projectionSchema=z.strictObject({category:z.enum(['food','mobility','home','work','other']),kind:z.enum(['product','item','service']),
 purpose:purposeSchema,feature:featureSchema});
export type Projection=z.infer<typeof projectionSchema>;
export type InsightSource={id:string;rev:string;description:string;reasonUnavailable?:string;kind:Source['kind'];category:Projection['category'];language:Source['language'];
 country:string;location:string;date:string;quantity:string|null;quantityUnit?:string|null;budget:string|null;currency:string;budgetUnit:string;
 purpose:Projection['purpose']|null;feature:Projection['feature']|null;own:boolean;anonymized:boolean;consent:boolean;consentState?:'granted'|'revoked'|'notGranted'};
export type InsightPair={a:InsightSource;b:InsightSource};
export const remoteLimit=3,exactLimit=6,sourceLimit=24;
// Positive allowlist: all free text and other source fields are removed, not redacted by a best-effort regex.
export function projection(source:InsightSource):Projection|undefined{
 if(!source.consent||!source.anonymized)return;
 return projectionSchema.safeParse({category:source.category,kind:source.kind,purpose:source.purpose,feature:source.feature}).data;
}
const localSource=(s:InsightSource):Source=>({id:s.id,kind:s.kind,language:s.language,block:s.category,text:s.description});
const exactText=(s:InsightSource)=>JSON.stringify([s.kind,s.category,s.language,normalize(s.description,s.language).key]);
export function insightPlan(sources:readonly InsightSource[]){
 const seen=new Set<string>();
 const clean=sources.slice(0,sourceLimit).filter(s=>{
  if(seen.has(s.id)||!locales.includes(s.language)||!projection(s))return false;seen.add(s.id);return true;
 }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const exact:InsightPair[]=[],remote:InsightPair[]=[];
 const groups=new Map<string,InsightSource[]>(),blocks=new Map<string,InsightSource[]>();
 for(const s of clean){
  const key=exactText(s),group=groups.get(key)??[];
  // Adjacent exact pairs only: no transitive inference or union of source records.
  const previous=group.at(-1);
  if(previous&&exact.length<exactLimit&&exactEquivalent(localSource(previous),localSource(s)))exact.push({a:previous,b:s});
  group.push(s);groups.set(key,group);
  if(previous)continue; // exact representatives prevent redundant comparisons
  const scope=`${s.kind}:${s.category}:${s.purpose}`,block=blocks.get(scope)??[];
  block.push(s);blocks.set(scope,block);
 }
 for(const block of blocks.values())for(let i=1;i<block.length&&remote.length<sourceLimit;i++){
  const a=block[i-1],b=block[i];
  if(a.id!==b.id)remote.push({a,b});
 }
 return {exact,remote};
}
export const insightViews=['suggested','confirmed','dismissed'] as const;
export type InsightView=typeof insightViews[number];
