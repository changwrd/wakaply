import {z} from 'zod';
import {locales,type Locale} from '../i18n/locales.ts';
import {equivalenceVeto} from './guard.ts';

export const verdicts=['equivalent','related','distinct','insufficient_evidence'] as const;
export const reasons=['same_requirements','alternative_not_interchangeable','specification_conflict','negation_conflict','different_need','ambiguous_details','untrusted_instruction'] as const;
const allowedReasons={equivalent:['same_requirements'],related:['alternative_not_interchangeable'],distinct:['specification_conflict','negation_conflict','different_need'],insufficient_evidence:['ambiguous_details','untrusted_instruction']} as const;
export const decisionSchema=z.strictObject({verdict:z.enum(verdicts),reason:z.enum(reasons)});
export type Decision=z.infer<typeof decisionSchema>;
export function decision(value:unknown):Decision|undefined{
 const check=decisionSchema.safeParse(value);
 return check.success&&(allowedReasons[check.data.verdict] as readonly string[]).includes(check.data.reason)?check.data:undefined;
}
export type Source={id:string;language:Locale;kind:'product'|'item'|'service';block:string;text:string;
 quantity?:{value:string;unit:string};budget?:{amount:string;currency:string;unit:string};geography?:{country:string;area:string}};
export function normalize(text:string,language:Locale){
 if(!locales.includes(language))throw new Error('Unsupported demand language');
 // NFC only: never fold case/accents, compatibility glyphs, punctuation, digits, or negations.
 return {language,key:text.normalize('NFC').replace(/\p{White_Space}+/gu,' ').replace(/^ | $/g,''),original:text};
}
export const pairKey=(a:string,b:string)=>JSON.stringify(a<b?[a,b]:[b,a]);
const exactKey=(source:Source)=>{const {language,key}=normalize(source.text,source.language);
 return key?JSON.stringify([language,source.kind,source.block,key]):null;};
export const exactEquivalent=(a:Source,b:Source)=>{const key=exactKey(a);return key!==null&&key===exactKey(b);};
export type Edge={left:string;right:string;decision:Decision};
function unique(records:readonly Source[]){
 const users=new Map<string,Source>();
 for(const record of records){
  const prior=users.get(record.id);
  if(prior&&JSON.stringify(prior)!==JSON.stringify(record))throw new Error('Conflicting demand source reference');
  users.set(record.id,record);
 }
 return [...users.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function candidates(records:readonly Source[]){
 const blocks=new Map<string,Source[]>();
 for(const record of unique(records)){
  const key=JSON.stringify([record.kind,record.block]);if(!record.block)continue;
  const list=blocks.get(key)??[];list.push(record);blocks.set(key,list);
 }
 const result:[Source,Source][]=[];const seen=new Set<string>();
 for(const block of blocks.values()){
  // At most four forward neighbors per unique normalized text and 64 total requests per run.
  const representatives=block.filter(item=>{const key=exactKey(item)??pairKey(item.id,item.id);
   if(seen.has(key))return false;seen.add(key);return true;});
  for(let index=0;index<representatives.length;index++){
   for(let next=index+1;next<Math.min(index+5,representatives.length);next++){
    result.push([representatives[index],representatives[next]]);if(result.length===64)return result;
   }
  }
 }
 return result;
}
export function groups(records:readonly Source[],edges:readonly Edge[]){
 const index=new Map<string,Set<Decision['verdict']>>();
 for(const edge of edges){
  if(edge.left===edge.right||!decision(edge.decision))continue;
  const key=pairKey(edge.left,edge.right),values=index.get(key)??new Set<Decision['verdict']>();
  values.add(edge.decision.verdict);index.set(key,values);
 }
 const confirmed=(a:Source,b:Source)=>{
  if(a.kind!==b.kind)return false;
  const values=index.get(pairKey(a.id,b.id));
  return values?values.size===1&&values.has('equivalent')&&!equivalenceVeto(a,b):exactEquivalent(a,b);
 };
 const clusters:Source[][]=[];
 for(const record of unique(records)){
  const group=clusters.find(cluster=>cluster.every(member=>confirmed(record,member)));
  if(group)group.push(record);else clusters.push([record]);
 }
 return clusters.map(sources=>({count:sources.length,sources}));
}
