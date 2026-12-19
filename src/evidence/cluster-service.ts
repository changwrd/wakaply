import {z} from 'zod';
import {createHash} from 'node:crypto';
import {scoped,type Identity} from '../phase2/db.ts';
import {aiConfig} from '../ai/config.ts';
import {deepSeekFlash1214} from '../ai/fireworks.ts';
import {executeClusterPlan,requirements,plannedPair,clusterProfile,type clusterProjection,type ClusterOutcome,type ClusterStore} from './cluster-engine.ts';
import {purposes} from '../insights/model.ts';
import {countries} from '../domain/places.ts';
import type {Topic} from './model.ts';
import type {Decision} from '../matching/domain.ts';
import type {Locale} from '../i18n/locales.ts';

// Server-side DAL only. Callers supply authenticated server identity, never
// serialized client identity. No scheduled worker or publication path.
const uuid=z.uuid();
export const clusterScope=z.tuple([z.string().refine(v=>countries.includes(v)),z.iso.date().refine(v=>/-(01|04|07|10)-01$/.test(v))]);
const scope=clusterScope;
const consent=z.discriminatedUnion('agree',[
 z.strictObject({agree:z.literal(true),purpose:z.enum(purposes),requirement:z.enum(requirements)}),
 z.strictObject({agree:z.literal(false)})
]);
export const setClusterConsent=(user:Identity,revision:string,input:unknown)=>{
 const value=consent.parse(input);
 return scoped(user,async q=>{await q('select wakaply.cluster_consent($1::uuid,$2::boolean,$3::text,$4::text)',
  uuid.parse(revision),value.agree,value.agree?value.purpose:null,value.agree?value.requirement:null);});
};
export const approveClusterProjection=(user:Identity,revision:string)=>scoped(user,async q=>{
 await q('select wakaply.cluster_review_projection($1::uuid)',uuid.parse(revision));
});
export const reviewCluster=(user:Identity,id:string,confirm:boolean)=>scoped(user,async q=>{
 await q('select wakaply.cluster_review($1::uuid,$2::boolean)',uuid.parse(id),z.boolean().parse(confirm));
});
export const readClusterReviewQueue=(user:Identity,country:string,period:string)=>scoped(user,async q=>
 (await q<{data:unknown}>('select wakaply.cluster_review_queue($1::text,$2::date) as data',...scope.parse([country,period]))).map(row=>row.data));
export const readClusterProjectionQueue=(user:Identity,country:string,period:string)=>scoped(user,async q=>
 (await q<{data:unknown}>('select wakaply.cluster_projection_queue($1::text,$2::date) as data',...scope.parse([country,period]))).map(row=>row.data));

type Descriptor=z.infer<typeof clusterProjection>;
type State='pending'|'confirmed'|'rejected';
export type ClusterWorkbench={
 sources:{revision:string;topic:Topic;kind:Descriptor['kind'];language:Locale;self:boolean;descriptor:Descriptor|null;
  consent:'missing'|'pending'|'approved'|'revoked'}[];
 pairs:(Decision&{id:string;left:string;right:string;confirmed:boolean;rejected:boolean;reviewed:boolean;method:'exact'|'ai';profile:string;projection:[Descriptor,Descriptor]})[];
 groups:{id:string;members:string[];state:State;version:number;live:boolean;ai:number}[];
 threshold:number;audit:{event:string;at:string}[];
};
export const loadClusterWorkbench=(user:Identity,country:string,period:string)=>scoped(user,async q=>
 (await q<{data:ClusterWorkbench}>('select wakaply.cluster_workbench($1,$2::date) as data',...scope.parse([country,period])))[0].data);
export type ClusterPublication={
 id:string;reason:'published'|'withheld'|'unconfirmed'|'threshold'|'openQuarter'|'claimed'|'stale'|'mixedTopic'|'self'|'disabled'|'ready';
 statistics:null|{missingBudget:number;budgets:{currency:string;basis:'unit'|'total'|'hour'|'day';observations:number;median:string}[]};
 reopen:boolean;proofs:{id:string;left:string;right:string}[]|null;
};
export const readClusterPublication=(user:Identity,country:string,period:string)=>scoped(user,async q=>
 (await q<{data:ClusterPublication}>('select wakaply.cluster_publication_readiness($1,$2::date) as data',...scope.parse([country,period]))).map(row=>row.data));
export const readOwnerClusterConsent=(user:Identity,source:string)=>scoped(user,async q=>
 (await q<{data:{revision:string;state:'missing'|'pending'|'approved'|'revoked'}|null}>(
  'select wakaply.cluster_owner_consent($1::uuid) as data',uuid.parse(source)))[0].data);

export function clusterSetup(env=process.env){
 if(env.WAKAPLY_PUBLIC_CLUSTERING_ENABLED!=='on'||env.WAKAPLY_AI_ENABLED!=='on')return {status:'disabled' as const};
 try{
  const config=aiConfig(env);
  if(config.model!==deepSeekFlash1214)return {status:'unavailable' as const};
  const micro=(n:string)=>BigInt(n.split('.')[0]+(n.split('.')[1]??'').padEnd(6,'0'));
  const scaled=3n*(BigInt(config.input)*micro(config.inputRate)+BigInt(config.output)*micro(config.outputRate));
  const value=scaled.toString().padStart(13,'0');
  const maximum=`${value.slice(0,-12)}.${value.slice(-12)}`;
  const quote=createHash('sha256').update(JSON.stringify([clusterProfile,config.model,config.input,config.output,config.inputRate,config.outputRate,config.cap])).digest('hex');
  return {status:'ready' as const,config,maximum,quote};
 }catch{return {status:'unavailable' as const};}
}
async function fetchPlan(user:Identity,country:string,period:string,target?:readonly [string,string]){
 const filters=scope.parse([country,period]);
 return scoped(user,async q=>{
  if(target){
   const [row]=await q<{data:unknown}>('select wakaply.cluster_target($1,$2::date,$3::uuid,$4::uuid) as data',
    ...filters,...z.tuple([uuid,uuid]).parse(target));
   return row.data?[row.data]:[];
  }
  return (await q<{data:unknown}>('select wakaply.cluster_plan($1::text,$2::date) as data',...filters)).map(row=>row.data);
 });
}
export async function generateExactCandidates(user:Identity,country:string,period:string,target?:readonly [string,string]):Promise<ClusterOutcome>{
 try{
  const plan=z.array(plannedPair).max(18).parse(await fetchPlan(user,country,period,target));
  for(const pair of plan.filter(p=>p.exact&&!p.conflict)){
   const key=createHash('sha256').update(JSON.stringify(['public-cluster-exact-v1',pair.left,pair.right])).digest('hex');
   const result=await scoped(user,async q=>(await q<{outcome:string}>('select * from wakaply.cluster_book($1::uuid,$2::uuid,$3,$4,null,null,null,null,null,null)',
    pair.left,pair.right,'exact',key))[0].outcome);
   if(result==='limit')return 'limited';
   if(result==='stale')return 'stale';
   if(result!=='recorded'&&result!=='existing')return 'failure';
  }
  return 'completed';
 }catch{return 'failure';}
}
export async function analyzePublicEvidence(user:Identity,country:string,period:string,quote?:string,target?:readonly [string,string]):Promise<ClusterOutcome>{
 const setup=clusterSetup();
 if(setup.status!=='ready')return setup.status;
 try{
  const {config}=setup;
  if(quote!==setup.quote||user.aal!=='aal2')return 'unavailable';
  const plan=await fetchPlan(user,country,period,target);
  const store:ClusterStore={
   book:(pair,hash)=>scoped(user,async q=>(await q<{outcome:string;ticket:string|null}>(
    'select * from wakaply.cluster_book($1::uuid,$2::uuid,$3,$4,$5,$6::int,$7::int,$8::numeric,$9::numeric,$10::numeric)',
    pair.left,pair.right,pair.exact?'exact':'ai',hash,config.model,config.input,config.output,config.inputRate,config.outputRate,config.cap))[0]),
   prepare:ticket=>scoped(user,async q=>(await q<{data:unknown}>('select wakaply.cluster_prepare($1::uuid) as data',ticket))[0].data),
   settle:(ticket,usage,decision)=>scoped(user,async q=>(await q<{saved:boolean}>(
    'select wakaply.cluster_settle($1::uuid,$2::int,$3::int,$4,$5) as saved',
    ticket,usage?.prompt_tokens??null,usage?.completion_tokens??null,decision?.verdict??null,decision?.reason??null))[0].saved)
  };
  return await executeClusterPlan(plan,config,store,fetch);
 }catch{return 'failure';}
}
