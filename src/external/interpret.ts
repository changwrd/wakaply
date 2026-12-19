import 'server-only';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {scoped,type Identity} from '../phase2/db.ts';
import type {AiConfig} from '../ai/config.ts';
import {sendStructuredRequest,usageSchema,type Usage} from '../ai/fireworks.ts';
import {publicationId} from './connector.ts';
import {decodeExternalInterpretation,externalAiSetup,externalInterpretProfile,externalSnapshotSchema,prompt,wire,type ExternalInterpretation,type ExternalSnapshot} from './interpretation.ts';

export {externalAiSetup,externalOutcomeClass,externalInterpretProfile,externalOutcomeClasses,externalRelationships,externalLimitations} from './interpretation.ts';
export const externalInterpretInput=z.strictObject({publication:publicationId,lot:z.string().regex(/^(?:LOT-\d{4})?$/),
 quote:z.string().regex(/^[a-f0-9]{64}$/),approve:z.literal(true),confirmCost:z.literal(true)});
type Store={
 book:(config:AiConfig,snapshot:ExternalSnapshot,fingerprint:string)=>Promise<{outcome:string;ticket:string|null}>;
 prepare:(ticket:string)=>Promise<unknown>;
 settle:(ticket:string,usage:Usage|undefined,valid:boolean,result:ExternalInterpretation|undefined)=>Promise<boolean>;
};
function storeFor(user:Identity):Store{
 return {
  book:(config,snapshot,fingerprint)=>scoped(user,async q=>(await q<{outcome:string;ticket:string|null}>(`select * from wakaply.external_interpret_book($1,$2,$3,$4,$5,$6::jsonb,$7,$8::int,$9::int,$10::numeric,$11::numeric,$12::numeric)`,
   snapshot.source,snapshot.publication,snapshot.observation.lot??'',externalInterpretProfile,fingerprint,JSON.stringify(snapshot),
   config.model,config.input,config.output,config.inputRate,config.outputRate,config.cap))[0]),
  prepare:ticket=>scoped(user,async q=>(await q<{data:unknown}>('select wakaply.external_interpret_prepare($1::uuid) as data',ticket))[0].data),
  settle:(ticket,usage,valid,result)=>scoped(user,async q=>(await q<{ok:boolean}>('select wakaply.external_interpret_settle($1::uuid,$2::int,$3::int,$4,$5::jsonb) as ok',
   ticket,usage?.prompt_tokens??null,usage?.completion_tokens??null,valid,result?JSON.stringify(result):null))[0].ok)
 };
}
export type ExternalInterpretOutcome='completed'|'cached'|'busy'|'budget'|'limited'|'stale'|'disabled'|'unavailable'|'failure'|'permission';
export async function interpretExternalObservation(user:Identity,input:unknown,send:typeof fetch=fetch):Promise<ExternalInterpretOutcome>{
 const setup=externalAiSetup();if(setup.status!=='ready')return setup.status;
 const parsed=externalInterpretInput.safeParse(input);if(!parsed.success)return 'permission';
 if(parsed.data.quote!==setup.quote||user.aal!=='aal2')return 'unavailable';
 const {config}=setup;
 try{
  const snapshot=externalSnapshotSchema.safeParse(await scoped(user,async q=>
   (await q<{data:unknown}>('select wakaply.external_interpret_data($1,$2,$3) as data','ted',parsed.data.publication,parsed.data.lot))[0]?.data)).data;
  if(!snapshot)return 'unavailable';
  const body=wire(snapshot,config),payload=JSON.stringify(snapshot);
  if(Buffer.byteLength(prompt)+Buffer.byteLength(payload)+64>config.input)return 'unavailable';
  const fingerprint=createHash('sha256').update(JSON.stringify([externalInterpretProfile,snapshot])).digest('hex');
  const store=storeFor(user),booked=await store.book(config,snapshot,fingerprint);
  if(booked.outcome==='cached')return 'cached';
  if(['busy','budget','limited','stale'].includes(booked.outcome))return booked.outcome as ExternalInterpretOutcome;
  if(booked.outcome!=='reserved'||!booked.ticket)return 'failure';
  const ticket=booked.ticket,prepared=externalSnapshotSchema.safeParse(await store.prepare(ticket)).data;
  if(!prepared||JSON.stringify(prepared)!==JSON.stringify(snapshot)){await store.settle(ticket,undefined,false,undefined);return 'stale';}
  const response=await sendStructuredRequest(config,body,send);
  const usage='envelope' in response?usageSchema.safeParse(response.envelope?.usage).data:undefined;
  const result=usage&&usage.prompt_tokens<=config.input&&usage.completion_tokens<=config.output&&'envelope' in response
   ?decodeExternalInterpretation(response.envelope?.choices,snapshot).result:undefined;
  const saved=await store.settle(ticket,usage,Boolean(result),result);
  if(!result)return 'failure';
  return saved?'completed':'stale';
 }catch{return 'failure';}
}
export const externalReviewInput=z.strictObject({id:z.uuid(),decision:z.enum(['accepted','rejected','reopen'])});
export async function reviewExternalInterpretation(user:Identity,input:unknown){
 const parsed=externalReviewInput.safeParse(input);if(!parsed.success||user.aal!=='aal2')return 'permission';
 try{await scoped(user,async q=>{await q('select wakaply.external_interpret_review($1::uuid,$2)',parsed.data.id,parsed.data.decision);});return 'completed';}
 catch{return 'failure';}
}
