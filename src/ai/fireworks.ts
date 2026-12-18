import {Buffer} from 'node:buffer';
import {z} from 'zod';
import type {AiConfig,AiCode} from './config.ts';
import {knownFinishReason,tokenCount,type InferenceDiagnostic} from './diagnostics.ts';

export const categories=['food','mobility','home','work','other'] as const;
export const deepSeekFlash1214='accounts/fireworks/models/deepseek-v4p1-flash-1214';
export const categorySchema=z.enum(categories);
export type Category=z.infer<typeof categorySchema>;
export const output=z.strictObject({category:categorySchema});
export type Output=z.infer<typeof output>;
export const usageSchema=z.object({prompt_tokens:tokenCount,completion_tokens:tokenCount,total_tokens:tokenCount})
 .refine(u=>u.prompt_tokens>0&&u.prompt_tokens+u.completion_tokens===u.total_tokens);
export type Usage=z.infer<typeof usageSchema>;
export type Inference={usage?:Usage;result?:Output;error?:AiCode;diagnostic?:InferenceDiagnostic};
export const promptVersion='category-echo-v1';
const endpoint='https://api.fireworks.ai/inference/v1/chat/completions';
const envelopeSchema=z.object({usage:z.unknown().optional(),choices:z.unknown().optional()});
const choiceSchema=z.tuple([z.object({finish_reason:z.unknown().optional(),message:z.unknown().optional()})]);
const messageSchema=z.object({content:z.unknown().optional()});
class BodyTooLarge extends Error {}

async function readJson(response:Response){
 const reader=response.body?.getReader();if(!reader)throw new Error('Missing response body');
 let size=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true});
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>64*1024)throw new BodyTooLarge();body+=decoder.decode(value,{stream:true});}
  return JSON.parse(body+decoder.decode()) as unknown;
 }catch(error){void reader.cancel().catch(()=>{});throw error;
 }finally{reader.releaseLock();}
}

type OutputCheck=Pick<InferenceDiagnostic,'outcome'|'finishReason'>&{result?:Output};
function checkOutput(choices:unknown,category:Category):OutputCheck{
 const choice=choiceSchema.safeParse(choices);
 if(!choice.success)return {outcome:'unexpected_choices'};
 const {finish_reason:reason,message}=choice.data[0];
 const finishReason=knownFinishReason.safeParse(reason).data??(reason==null?'missing':'unknown');
 if(finishReason!=='stop')return {outcome:'non_stop_finish',finishReason};
 const parsedMessage=messageSchema.safeParse(message);
 if(!parsedMessage.success)return {outcome:'unexpected_choices',finishReason};
 const {content}=parsedMessage.data;
 if(content==null)return {outcome:'missing_content',finishReason};
 if(typeof content!=='string')return {outcome:'unexpected_choices',finishReason};
 if(!content.trim())return {outcome:'empty_content',finishReason};
 let decoded:unknown;
 try{decoded=JSON.parse(content);}catch{return {outcome:'invalid_json',finishReason};}
 const result=output.safeParse(decoded);
 if(!result.success)return {outcome:'schema_validation_failure',finishReason};
 if(result.data.category!==category)return {outcome:'category_mismatch',finishReason};
 return {outcome:'validated',finishReason,result:result.data};
}
function failure(error:AiCode,outcome:InferenceDiagnostic['outcome']):Inference{
 return {error,diagnostic:{outcome,usage:'unavailable'}};
}
export async function infer(config:AiConfig,category:Category,send:typeof fetch=fetch):Promise<Inference>{
 // Only fixed instructions and an enumerated category can leave this module.
 if(!categorySchema.safeParse(category).success)return {error:'permission'};
 const content=`Return a JSON object with category set to "${category}".`;
 if(Buffer.byteLength(content)>config.input)return {error:'configuration'};
 const response=await requestStructured(config,[{role:'user',content}],'category_check',z.toJSONSchema(output),send);
 if('failure' in response)return response.failure;
 const parsed=response.envelope;
  const measured=usageSchema.safeParse(parsed?.usage).data;
  const reported=z.object({prompt_tokens:z.unknown().optional(),completion_tokens:z.unknown().optional()}).safeParse(parsed?.usage).data;
  const overLimit=Boolean(measured&&(measured.prompt_tokens>config.input||measured.completion_tokens>config.output));
  const {result,...checked}=checkOutput(parsed?.choices,category);
  const diagnostic:InferenceDiagnostic={...checked,usage:overLimit?'over_limit':measured?'valid':parsed?.usage==null?'unavailable':'invalid',
   inputTokens:tokenCount.safeParse(reported?.prompt_tokens).data,outputTokens:tokenCount.safeParse(reported?.completion_tokens).data};
  // Partial/inconsistent counts are diagnostic only; they never release a hold or enable caching.
  if(!measured||overLimit)return {usage:measured,error:'usage',diagnostic};
  return result?{usage:measured,result,diagnostic}:{usage:measured,error:'output',diagnostic};
}

export function structuredRequestBody(config:AiConfig,messages:{role:'system'|'user';content:string}[],name:string,
 schema:z.core.JSONSchema.BaseSchema,controls?:Readonly<{reasoning_effort:'none'}>){
 return {model:config.model,n:1,stream:false,temperature:0,service_tier:'default',
  messages,prompt_truncate_len:config.input,max_tokens:config.output,
  context_length_exceeded_behavior:'error',response_format:{type:'json_schema',json_schema:{name,schema}},
  ...(controls?{reasoning_effort:controls.reasoning_effort}:{})};
}
export async function requestStructured(config:AiConfig,messages:{role:'system'|'user';content:string}[],name:string,
 schema:z.core.JSONSchema.BaseSchema,send:typeof fetch){
 return sendStructuredRequest(config,structuredRequestBody(config,messages,name,schema),send);
}
export async function sendStructuredRequest(config:AiConfig,body:ReturnType<typeof structuredRequestBody>,
 send:typeof fetch):Promise<{failure:Inference}|{envelope:z.infer<typeof envelopeSchema>|undefined}>{
 const signal=AbortSignal.timeout(config.timeout);
 try{
  const response=await send(endpoint,{method:'POST',headers:{Authorization:`Bearer ${config.key}`,'Content-Type':'application/json'},
   cache:'no-store',redirect:'error',signal,body:JSON.stringify(body)});
  if(!response.ok){
   void response.body?.cancel().catch(()=>{});
   return {failure:[401,403].includes(response.status)?failure('authentication','authentication'):failure('provider','provider_failure')};
  }
  let envelope:unknown;
  try{envelope=await readJson(response);}catch(error){
   return {failure:signal.aborted?failure('timeout','timeout')
    :failure('output',error instanceof BodyTooLarge?'response_size_exceeded':'response_decoding_failure')};
  }
  const parsed=envelopeSchema.safeParse(envelope).data;
  return {envelope:parsed};
 }catch{return {failure:signal.aborted?failure('timeout','timeout'):failure('provider','provider_failure')};}
}
