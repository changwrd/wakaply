import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {z} from 'zod';
import {aiConfig,type AiConfig} from '../ai/config.ts';
import {deepSeekFlash1214,sendStructuredRequest,structuredRequestBody,usageSchema,type Usage} from '../ai/fireworks.ts';
import {decodeEvidenceDecision,evidenceJsonSchema,evidencePrompt} from '../matching/assessment.ts';
import {equivalenceVeto} from '../matching/guard.ts';
import type {Decision} from '../matching/domain.ts';
import {insightPlan,projection,projectionSchema,remoteLimit,type InsightPair,type InsightSource} from './model.ts';

export type Outcome='completed'|'budget'|'interrupted'|'unavailable'|'empty'|'failure';
export type InsightsStore={
 exact:(pair:InsightPair)=>Promise<boolean>;
 reserve:(pair:InsightPair,digest:string)=>Promise<{outcome:string;ticket:string|null}>;
 prepare:(ticket:string)=>Promise<unknown>;
 settle:(ticket:string,usage:Usage|undefined,result:Decision|undefined)=>Promise<boolean>;
};
const instruction=`${evidencePrompt} Only controlled descriptors are provided. The original wording is not available. Do not assume hidden specifications.`;
const wire=(config:AiConfig,payload:unknown)=>structuredRequestBody(config,[{role:'system',content:instruction},
 {role:'user',content:JSON.stringify(payload)}],'business_demand_match',evidenceJsonSchema,{reasoning_effort:'none'});
// Bound the operator quote and avoid starting jobs when settings do not support the largest valid projection.
const inputFloor=Buffer.byteLength(instruction)+Buffer.byteLength(JSON.stringify(Array.from({length:2},()=>({category:'mobility',kind:'product',purpose:'transport',feature:'rechargeable'}))))+64;
export function insightsConfig(env:NodeJS.ProcessEnv=process.env){
 if(env.WAKAPLY_INSIGHTS_ENABLED!=='on'||env.WAKAPLY_AI_ENABLED!=='on')return {status:'disabled' as const};
 try{
  const config=aiConfig(env);
  if(config.model!==deepSeekFlash1214||config.input<inputFloor)return {status:'unavailable' as const};
  const maximum=remoteLimit*(config.input*Number(config.inputRate)+config.output*Number(config.outputRate))/1_000_000;
  const quote=createHash('sha256').update(JSON.stringify([config.model,config.input,config.output,config.inputRate,config.outputRate,config.cap,remoteLimit])).digest('hex');
  return {status:'ready' as const,config,maximum,quote};
 }catch{return {status:'unavailable' as const};}
}
const projectedPair=z.tuple([projectionSchema,projectionSchema]);
const scopeVeto=(pair:InsightPair)=>{
 const records=[pair.a,pair.b].map(s=>({id:s.id,language:s.language,kind:s.kind,block:s.category,text:s.description})) as
  [Parameters<typeof equivalenceVeto>[0],Parameters<typeof equivalenceVeto>[1]];
 return equivalenceVeto(...records);
};
export async function runInsights(sources:readonly InsightSource[],config:AiConfig,store:InsightsStore,send:typeof fetch):Promise<Outcome>{
 if(config.model!==deepSeekFlash1214||config.input<inputFloor)return 'unavailable';
 const {exact,remote}=insightPlan(sources);
 if(!exact.length&&!remote.length)return 'empty';
 for(const pair of exact)await store.exact(pair);
 let attempts=0;
 for(const pair of remote){
  if(attempts>=remoteLimit)break;
  const projectionPair=projectedPair.safeParse([projection(pair.a),projection(pair.b)]).data;
  if(!projectionPair)continue;
  const plannedWire=wire(config,projectionPair);
  const digest=createHash('sha256').update(JSON.stringify(['business-structured-v1',plannedWire])).digest('hex');
  const reservation=await store.reserve(pair,digest);
  if(reservation.outcome==='budget')return 'budget';
  if(reservation.outcome==='limit')break;
  if(reservation.outcome==='stale')return 'interrupted';
  if(reservation.outcome==='existing')continue;
  if(reservation.outcome!=='reserved'||!reservation.ticket)return 'failure';
  attempts++;
  const ticket=reservation.ticket;
  let usage:Usage|undefined,result:Decision|undefined,providerFailed=false,invalidated=false;
  try{
   // Re-read consent/versions in PostgreSQL after the hold commits, immediately before dispatch.
   const prepared=projectedPair.safeParse(await store.prepare(ticket)).data;
   if(!prepared||JSON.stringify(prepared)!==JSON.stringify(projectionPair))invalidated=true;
   else{
    const response=await sendStructuredRequest(config,wire(config,prepared),send);
    if('failure' in response)providerFailed=true;
    else{
    usage=usageSchema.safeParse(response.envelope?.usage).data;
    const bounded=usage&&usage.prompt_tokens<=config.input&&usage.completion_tokens<=config.output;
    if(bounded){
     result=decodeEvidenceDecision(response.envelope?.choices,scopeVeto(pair)).result;
     if(result?.verdict==='equivalent'&&(prepared[0].feature==='unspecified'||prepared[1].feature==='unspecified'||prepared[0].feature!==prepared[1].feature))
      result={verdict:'insufficient_evidence',reason:'ambiguous_details'};
    }
     if(!result)providerFailed=true;
    }
   }
  }catch{providerFailed=true;}
  const saved=await store.settle(ticket,usage,result);
  if(providerFailed)return 'failure';
  if(invalidated)return 'interrupted';
  if(!saved)return 'interrupted';
 }
 return 'completed';
}
