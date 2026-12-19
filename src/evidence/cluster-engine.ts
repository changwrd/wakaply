import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {z} from 'zod';
import type {AiConfig} from '../ai/config.ts';
import {categorySchema,deepSeekFlash1214,sendStructuredRequest,structuredRequestBody,usageSchema,type Usage} from '../ai/fireworks.ts';
import {decodeEvidenceDecision,evidenceJsonSchema,evidencePrompt} from '../matching/assessment.ts';
import type {Decision} from '../matching/domain.ts';
import {purposes} from '../insights/model.ts';
import {evidenceTopics} from './model.ts';

export const requirements=['unspecified','battery_only','mains_only','unpowered_only','onsite_only','remote_only'] as const;
export const clusterProjection=z.strictObject({topic:z.enum(evidenceTopics),kind:z.enum(['product','item','service']),
 category:categorySchema,purpose:z.enum(purposes),requirement:z.enum(requirements)});
const projectionPair=z.tuple([clusterProjection,clusterProjection]);
export const plannedPair=z.strictObject({left:z.uuid(),right:z.uuid(),exact:z.boolean(),conflict:z.boolean(),numericDetail:z.boolean(),projection:projectionPair})
 .refine(pair=>pair.left<pair.right&&pair.projection[0].category===pair.projection[1].category);
export type ClusterPair=z.infer<typeof plannedPair>;
export type ClusterOutcome='completed'|'disabled'|'unavailable'|'budget'|'limited'|'stale'|'failure';
export type ClusterStore={
 book(pair:ClusterPair,hash:string):Promise<{outcome:string;ticket:string|null}>;
 prepare(ticket:string):Promise<unknown>;
 settle(ticket:string,usage:Usage|undefined,decision:Decision|undefined):Promise<boolean>;
};
export const clusterProfile='public-cluster-deepseek-v1';
export const exactProfile='public-cluster-exact-v1';
const prompt=`${evidencePrompt} Compare reviewed enum descriptors only. Different descriptions may use the same descriptors. A shared topic alone cannot establish interchangeability. Unknown required details warrant abstention.`;
const wire=(config:AiConfig,projection:z.infer<typeof projectionPair>)=>structuredRequestBody(config,
 [{role:'system',content:prompt},{role:'user',content:JSON.stringify(projection)}],'public_demand_match',evidenceJsonSchema,{reasoning_effort:'none'});
const fingerprint=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const power=new Set(['battery_only','mains_only','unpowered_only']);
const delivery=new Set(['onsite_only','remote_only']);
function conflict([a,b]:z.infer<typeof projectionPair>){
 return a.requirement!==b.requirement&&[power,delivery].some(values=>values.has(a.requirement)&&values.has(b.requirement));
}

// The production entry point supplies only guarded database results. No raw
// descriptions, locale, location, source keys or contributor data enter wire().
export async function executeClusterPlan(plan:readonly unknown[],config:AiConfig,store:ClusterStore,send:typeof fetch):Promise<ClusterOutcome>{
 if(config.model!==deepSeekFlash1214)return 'unavailable';
 const parsed=z.array(plannedPair).max(18).safeParse(plan);
 if(!parsed.success)return 'failure';
 const ordered=parsed.data.sort((a,b)=>Number(b.exact)-Number(a.exact)||(a.left<b.left?-1:a.left>b.left?1:a.right<b.right?-1:a.right>b.right?1:0));
 const seen=new Set<string>();let dispatched=0;
 for(const pair of ordered){
  const ids=[pair.left,pair.right];
  if(pair.conflict||conflict(pair.projection)||seen.has(ids.join(':')))continue;
  seen.add(ids.join(':'));
  if(!pair.exact&&dispatched>=3)return 'limited';
  const body=wire(config,pair.projection);
  const serialized=JSON.stringify(pair.projection);
  if(!pair.exact&&Buffer.byteLength(prompt)+Buffer.byteLength(serialized)+64>config.input)return 'unavailable';
  const booked=await store.book(pair,fingerprint(pair.exact?[exactProfile,ids]:[clusterProfile,ids,body]));
  if(booked.outcome==='existing'||booked.outcome==='recorded')continue;
  if(booked.outcome==='budget'||booked.outcome==='stale')return booked.outcome;
  if(booked.outcome==='limit')return 'limited';
  if(pair.exact||booked.outcome!=='reserved'||!booked.ticket)return 'failure';
  const ticket=booked.ticket;
  const prepared=projectionPair.safeParse(await store.prepare(ticket)).data;
  if(!prepared||JSON.stringify(prepared)!==serialized){
   await store.settle(ticket,undefined,undefined);return 'stale';
  }
  dispatched++;
  const response=await sendStructuredRequest(config,wire(config,prepared),send);
  const usage='envelope' in response?usageSchema.safeParse(response.envelope?.usage).data:undefined;
  let decision=usage&&usage.prompt_tokens<=config.input&&usage.completion_tokens<=config.output&&'envelope' in response
   ?decodeEvidenceDecision(response.envelope?.choices).result:undefined;
  if(decision?.verdict==='equivalent'&&(pair.numericDetail||JSON.stringify(prepared[0])!==JSON.stringify(prepared[1])||prepared[0].requirement==='unspecified'))
   decision={verdict:'insufficient_evidence',reason:'ambiguous_details'};
  const saved=await store.settle(ticket,usage,decision);
  if(!decision)return 'failure';
  if(!saved)return 'stale';
 }
 return 'completed';
}
