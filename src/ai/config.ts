import {z} from 'zod';

const model=z.string().regex(/^accounts\/fireworks\/models\/[a-z0-9][a-z0-9-]{0,95}$/);
const rate=z.string().regex(/^(?:0|[1-9]\d{0,3})(?:\.\d{1,6})?$/).refine(v=>Number(v)>0);
const cap=z.string().regex(/^0(?:\.\d{1,6})?$/).refine(v=>Number(v)>0&&Number(v)<=0.25);
const tokens=(min:number,max:number)=>z.string().regex(/^\d{1,6}$/).transform(Number).pipe(z.number().int().min(min).max(max));
const settings=z.object({key:z.string().regex(/^[\x21-\x7e]+$/),model,pricedModel:model,inputRate:rate,outputRate:rate,cap,
 input:tokens(128,4096),output:tokens(16,1024),timeout:tokens(100,60_000)}).refine(v=>v.model===v.pricedModel);
export type AiConfig=z.output<typeof settings>;
export type AiCode='disabled'|'configuration'|'permission'|'budget'|'busy'|'authentication'|'timeout'|'provider'|'output'|'usage'|'storage';
export class AiError extends Error {
 readonly code:AiCode;
 constructor(code:AiCode){super(`Wakaply AI: ${code}`);this.name='AiError';this.code=code;}
}
export function inspectAiConfig(env:NodeJS.ProcessEnv){
 const fields={
  model:model.safeParse(env.FIREWORKS_MODEL),pricedModel:model.safeParse(env.FIREWORKS_PRICING_MODEL),
  inputRate:rate.safeParse(env.FIREWORKS_INPUT_USD_PER_MILLION),outputRate:rate.safeParse(env.FIREWORKS_OUTPUT_USD_PER_MILLION),
  cap:cap.safeParse(env.WAKAPLY_AI_CAP_USD??'0.25'),input:tokens(128,4096).safeParse(env.FIREWORKS_MAX_INPUT_TOKENS??'256'),
  output:tokens(16,1024).safeParse(env.FIREWORKS_MAX_OUTPUT_TOKENS??'32'),timeout:tokens(100,60_000).safeParse(env.FIREWORKS_TIMEOUT_MS??'8000'),
 };
 const issues=Object.entries(fields).filter(([,value])=>!value.success).map(([name])=>`missing_or_invalid_${name}`);
 if(fields.model.success&&fields.pricedModel.success&&fields.model.data!==fields.pricedModel.data)issues.push('pricing_model_mismatch');
 if(!env.FIREWORKS_API_KEY||!/^[\x21-\x7e]+$/.test(env.FIREWORKS_API_KEY))issues.push('missing_or_invalid_key');
 return {aiEnabled:env.WAKAPLY_AI_ENABLED==='on',model:fields.model.data??null,pricedModel:fields.pricedModel.data??null,
  inputRate:fields.inputRate.data??null,outputRate:fields.outputRate.data??null,cap:fields.cap.data??null,
  input:fields.input.data??null,output:fields.output.data??null,timeout:fields.timeout.data??null,issues};
}
export function aiConfig(env:NodeJS.ProcessEnv,requireEnabled=true):AiConfig{
 if(requireEnabled&&env.WAKAPLY_AI_ENABLED!=='on')throw new AiError('disabled');
 const result=settings.safeParse({key:env.FIREWORKS_API_KEY,model:env.FIREWORKS_MODEL,pricedModel:env.FIREWORKS_PRICING_MODEL,
  inputRate:env.FIREWORKS_INPUT_USD_PER_MILLION,outputRate:env.FIREWORKS_OUTPUT_USD_PER_MILLION,cap:env.WAKAPLY_AI_CAP_USD??'0.25',
  input:env.FIREWORKS_MAX_INPUT_TOKENS??'256',output:env.FIREWORKS_MAX_OUTPUT_TOKENS??'32',timeout:env.FIREWORKS_TIMEOUT_MS??'8000'});
 if(!result.success)throw new AiError('configuration');
 return result.data;
}
