import {AiError,aiConfig,type AiConfig} from './config.ts';
import {categorySchema,infer,promptVersion,type Category,type Usage} from './fireworks.ts';
import type {DiagnosticSink} from './diagnostics.ts';
import {scoped,type Identity} from '../phase2/db.ts';

type Scope={user:Identity;org:string;sale:string}|{user:null;org:null;sale:null};
type Reservation={outcome:'cached'|'busy'|'budget'|'reserved';reservation:string|null};
export type AiStore={category:()=>Promise<unknown>;reserve:(config:AiConfig,value:Category)=>Promise<Reservation>;settle:(ticket:string,usage:Usage|undefined,valid:boolean)=>Promise<void>};
function storeFor(scope:Scope):AiStore{
 const {user,org,sale}=scope;
 return {
  category:()=>scoped(user,async q=>(await q<{value:string}>('select wakaply.ai_category($1::uuid,$2::uuid) as value',org,sale))[0]?.value),
  reserve:(c,value)=>scoped(user,async q=>(await q<Reservation>(`select * from wakaply.ai_reserve($1::uuid,$2::uuid,$3,$4,$5,$6::int,$7::int,$8::numeric,$9::numeric,$10::numeric)`,
   org,sale,c.model,promptVersion,value,c.input,c.output,c.inputRate,c.outputRate,c.cap))[0]),
  settle:(ticket,usage,valid)=>scoped(user,async q=>{await q('select wakaply.ai_settle($1::uuid,$2::int,$3::int,$4::boolean)',ticket,usage?.prompt_tokens??null,usage?.completion_tokens??null,valid);})
 };
}
async function storage<T>(task:()=>Promise<T>){
 try{return await task();}catch(error){
  const cause=error as {code?:string;cause?:{code?:string}}|null;
  throw new AiError((cause?.cause?.code??cause?.code)==='42501'?'permission':'storage');
 }
}
export async function runCheck(config:AiConfig,store:AiStore,send?:typeof fetch,diagnose?:DiagnosticSink){
 const authorize=async()=>{
  const result=categorySchema.safeParse(await storage(store.category));
  if(!result.success)throw new AiError('permission');return result.data;
 };
 const category=await authorize();
 const booking=await storage(()=>store.reserve(config,category));
 if(booking?.outcome==='cached')return {category,cached:true};
 if(booking?.outcome==='budget'||booking?.outcome==='busy')throw new AiError(booking.outcome);
 if(booking?.outcome!=='reserved'||!booking.reservation)throw new AiError('storage');
 const ticket=booking.reservation;
 try{if(await authorize()!==category)throw new AiError('permission');}catch(error){
  // No dispatch occurred. Keep the hold conservatively; do not create a reusable result.
  await storage(()=>store.settle(ticket,undefined,false));throw error;
 }
 const response=await infer(config,category,send);
 try{await storage(()=>store.settle(ticket,response.usage,Boolean(response.result)));}
 finally{
  // Diagnostics cannot replace an error, influence settlement, or grant access to the result.
  try{if(response.diagnostic)diagnose?.(response.diagnostic);}catch{/* diagnostic sink is best-effort */}
 }
 if(!response.result)throw new AiError(response.error??'output');
 if(await authorize()!==category)throw new AiError('permission');
 return {...response.result,cached:false};
}

// Invoke only with a verified server identity. No HTTP endpoint, scheduler or UI calls this in Phase 3.1.
export function checkConsentedSale(user:Identity,org:string,sale:string){
 return runCheck(aiConfig(process.env),storeFor({user,org,sale}));
}
export function checkFictionalFixture(diagnose?:DiagnosticSink){
 return runCheck(aiConfig(process.env),storeFor({user:null,org:null,sale:null}),undefined,
  process.env.NODE_ENV==='development'?diagnose:undefined);
}
