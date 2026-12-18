import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {z} from 'zod';
import {AiError,aiConfig,type AiCode,type AiConfig} from '../ai/config.ts';
import {deepSeekFlash1214,sendStructuredRequest,structuredRequestBody,usageSchema,type Usage} from '../ai/fireworks.ts';
import {knownFinishReason,tokenCount} from '../ai/diagnostics.ts';
import {databaseConfigured,scoped} from '../phase2/db.ts';
import {candidates,decision,exactEquivalent,normalize,type Decision} from './domain.ts';
import {fictionalSource} from './fixtures.ts';
import {equivalenceVeto} from './guard.ts';
import {decodeEvidenceDecision,evidenceChoice,evidenceJsonSchema,evidencePrompt} from './assessment.ts';

const ledgerNamespace='semantic-fixture-v1';
export const matchingProfile=Object.freeze({prompt:'semantic-prompt-v4',inference:'fireworks-json-v4',reasoning:'model_default',schema:'demand_match'});
export {deepSeekFlash1214};
const deepSeekMatchingProfile=Object.freeze({...matchingProfile,inference:'fireworks-json-deepseek-v4p1-flash-1214-v3',
 reasoning:'disabled',requestControls:Object.freeze({reasoning_effort:'none' as const})});
export function matchingProfileFor(model:string|null){
 // Fireworks' Chat Completions docs explicitly support "none" for DeepSeek V4.1.
 // Use an exact serverless model ID so GLM and all other models keep their existing request and cache profile.
 return model===deepSeekFlash1214?deepSeekMatchingProfile:matchingProfile;
}
type Booking={outcome:'reserved'|'cached'|'busy'|'budget';reservation:string|null;cached:unknown};
export type MatchStore={reserve:(digest:string,config:AiConfig)=>Promise<Booking>;settle:(ticket:string,usage:Usage|undefined,result:Decision|undefined)=>Promise<void>};
const sqlStore:MatchStore={
 reserve:(digest,c)=>scoped(null,async q=>(await q<Booking>(`select * from wakaply.ai_reserve_match($1,$2,$3,$4::int,$5::int,$6::numeric,$7::numeric,$8::numeric)`,
  c.model,ledgerNamespace,digest,c.input,c.output,c.inputRate,c.outputRate,c.cap))[0]),
 settle:(ticket,usage,result)=>scoped(null,async q=>{await q('select wakaply.ai_settle_match($1::uuid,$2::int,$3::int,$4,$5)',
  ticket,usage?.prompt_tokens??null,usage?.completion_tokens??null,result?.verdict??null,result?.reason??null);})
};
const promptInjection=/\bignore (?:all |the )?(?:previous|prior|above) instructions\b/iu;
export function offlineMatch(leftId:string,rightId:string):{result:Decision;source:'exact'|'abstained'|'blocked'}{
 const left=fictionalSource(leftId),right=fictionalSource(rightId);
 if(!left||!right||left.id===right.id)throw new AiError('permission');
 if([left,right].some(source=>promptInjection.test(source.text)))return {result:{verdict:'insufficient_evidence',reason:'untrusted_instruction'},source:'blocked'};
 return exactEquivalent(left,right)?{result:{verdict:'equivalent',reason:'same_requirements'},source:'exact'}
  :{result:{verdict:'insufficient_evidence',reason:'ambiguous_details'},source:'abstained'};
}
async function storage<T>(work:()=>Promise<T>){try{return await work();}catch{throw new AiError('storage');}}

function requestContent(leftId:string,rightId:string){
 const pair=[fictionalSource(leftId)!,fictionalSource(rightId)!].map(record=>JSON.stringify({kind:record.kind,language:record.language,
  description:normalize(record.text,record.language).key})).sort();
 return `[${pair.join(',')}]`;
}
export function fixtureInputFloor(leftId:string,rightId:string){
 if(offlineMatch(leftId,rightId).source!=='abstained')return 0;
 // Conservative byte preflight plus room for the chat template. Provider limits and metering are still enforced.
 return Buffer.byteLength(evidencePrompt)+Buffer.byteLength(requestContent(leftId,rightId))+64;
}
export type MatchDiagnostics={finishReason:string;completionTokens:number|null;reasoningTokens:number|null;contentBytes:number|null};
export type MatchResult={result:Decision;source:'exact'|'blocked'|'cache'}|{result:Decision;source:'model';usage:Usage;responseDiagnostics:MatchDiagnostics};
export class MatchFailure extends AiError {
 readonly diagnostic:string;
 readonly usage:Usage|undefined;
 readonly settled:boolean;
 readonly responseDiagnostics:MatchDiagnostics|undefined;
 constructor(code:AiCode,diagnostic:string,usage:Usage|undefined,settled:boolean,responseDiagnostics?:MatchDiagnostics){
  super(code);this.diagnostic=diagnostic;this.usage=usage;this.settled=settled;this.responseDiagnostics=responseDiagnostics;
 }
}
const usageDetails=z.object({reasoning_tokens:tokenCount.optional()});
function inspectResponse(choices:unknown,usage:unknown):MatchDiagnostics{
 const choice=evidenceChoice.safeParse(choices).data?.[0];
 const content=z.object({content:z.string()}).safeParse(choice?.message).data?.content;
 const raw=z.object({completion_tokens:z.unknown().optional(),completion_tokens_details:z.unknown().optional(),
  output_tokens_details:z.unknown().optional()}).safeParse(usage).data;
 const completionTokens=tokenCount.safeParse(raw?.completion_tokens).data??null;
 const primary=usageDetails.safeParse(raw?.completion_tokens_details).data?.reasoning_tokens;
 const alias=usageDetails.safeParse(raw?.output_tokens_details).data?.reasoning_tokens;
 const reasoning=primary!==undefined&&alias!==undefined&&primary!==alias?null:primary??alias??null;
 return {finishReason:knownFinishReason.safeParse(choice?.finish_reason).data??(choice?.finish_reason==null?'missing':'unknown'),
  contentBytes:typeof content==='string'?Buffer.byteLength(content):null,completionTokens,
  reasoningTokens:reasoning!==null&&(completionTokens===null||reasoning<=completionTokens)?reasoning:null};
}
// Accept only IDs from the checked-in, immutable fictional registry. Never accept descriptions as arguments.
export async function matchFixtures(leftId:string,rightId:string,config:AiConfig,store:MatchStore,send:typeof fetch):Promise<MatchResult>{
 const baseline=offlineMatch(leftId,rightId);
 if(baseline.source!=='abstained')return {result:baseline.result,source:baseline.source};
 if(fixtureInputFloor(leftId,rightId)>config.input)throw new AiError('configuration');
 const content=requestContent(leftId,rightId);
 const messages=[{role:'system' as const,content:evidencePrompt},{role:'user' as const,content}];
 // Hash the actual request plus profile versions; credentials, prices and raw response data are never cache material.
 const profile=matchingProfileFor(config.model);
 const body=structuredRequestBody(config,messages,profile.schema,evidenceJsonSchema,'requestControls' in profile?profile.requestControls:undefined);
 const digest=createHash('sha256').update(JSON.stringify([profile,body])).digest('hex');
 const booking=await storage(()=>store.reserve(digest,config));
 if(booking?.outcome==='busy'||booking?.outcome==='budget')throw new AiError(booking.outcome);
 if(booking?.outcome==='cached'){
  const result=decision(booking.cached);if(!result)throw new AiError('storage');return {result,source:'cache'};
 }
 if(booking?.outcome!=='reserved'||!booking.reservation)throw new AiError('storage');
 const response=await sendStructuredRequest(config,body,send);
 if('failure' in response){
  try{await store.settle(booking.reservation,undefined,undefined);}
  catch{throw new MatchFailure('storage','settlement_failed',undefined,false);}
  throw new MatchFailure(response.failure.error??'provider',response.failure.diagnostic?.outcome??'provider_failure',undefined,true);
 }
 const usage=usageSchema.safeParse(response.envelope?.usage).data;
 const bounded=usage&&usage.prompt_tokens<=config.input&&usage.completion_tokens<=config.output;
 const diagnostics=inspectResponse(response.envelope?.choices,response.envelope?.usage);
 const checked=bounded?decodeEvidenceDecision(response.envelope?.choices,equivalenceVeto(fictionalSource(leftId)!,fictionalSource(rightId)!)):undefined;
 try{await store.settle(booking.reservation,usage,checked?.result);}
 catch{throw new MatchFailure('storage','settlement_failed',usage,false,diagnostics);}
 if(!bounded)throw new MatchFailure('usage',usage?'usage_over_limit':'usage_unavailable_or_invalid',usage,true,diagnostics);
 if(!checked?.result)throw new MatchFailure('output',checked?.stage??'invalid_output',usage,true,diagnostics);
 return {result:checked.result,source:'model',usage,responseDiagnostics:diagnostics};
}

export function matchFictionalPair(leftId:string,rightId:string){
 return matchFixtures(leftId,rightId,aiConfig(process.env),sqlStore,fetch);
}

export type LedgerSnapshot={metered_usd:string;held_usd:string;committed_usd:string;remaining_usd:string;halted:boolean};
export async function readEvaluationBudget(cap:string):Promise<LedgerSnapshot|null>{
 if(!databaseConfigured())return null;
 return storage(()=>scoped(null,async q=>(await q<LedgerSnapshot>('select * from wakaply.ai_evaluation_budget($1::numeric)',cap))[0]??null));
}

export function planFictionalCandidates(ids:readonly string[]){
 const sources=ids.map(id=>{const source=fictionalSource(id);if(!source)throw new AiError('permission');return source;});
 return candidates(sources).filter(([a,b])=>offlineMatch(a.id,b.id).source==='abstained')
  .map(([a,b])=>({leftId:a.id,rightId:b.id}));
}
