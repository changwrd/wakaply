import {scoped,type Identity} from '../phase2/db.ts';
import {authMode} from '../phase2/auth.ts';
import {insightsConfig,runInsights,type InsightsStore,type Outcome} from './engine.ts';
import {relationshipStates,type InsightPair,type InsightSource,type InsightView} from './model.ts';
import type {Decision} from '../matching/domain.ts';

type State=typeof relationshipStates[number];
export type ReviewPair={id:string;method:'ai'|'exact';verdict:Decision['verdict'];state:State;version:number;
 left:InsightSource;right:InsightSource;history:{reviewer:string|null;self:boolean;previous:State;decision:State;at:string}[]};
export type Finding={id:string;left:InsightSource;right:InsightSource;overlap:boolean;alternatives:{id:string;pairId:string;description:string}[]};
export type InsightsOverview={eligible:number;noAnonymized:number;noExternal:number;suggested:number;confirmed:number;related:number;dismissed:number;lastCompleted:string|null;
 sources:InsightSource[];pairs:ReviewPair[];findings:Finding[];target:ReviewPair|null;
 runs:{id:string;status:Outcome|'running';at:string;finished:string|null;by:string|null;bySelf:boolean;byVisible:boolean;
  considered:number|null;excluded:number|null;outsideWindow:number|null;suggestions:number;exact:number;ai:number}[]};
export const insightConfig=()=>authMode()==='supabase'?insightsConfig():{status:'disabled' as const};
export const loadInsights=(user:Identity,org:string,view:InsightView|'overview'|'history'|'consent',sale?:string,pair?:string)=>scoped(user,async q=>{
 const [row]=await q<{data:InsightsOverview}>('select wakaply.insight_dashboard($1::uuid,$2::text,$3::uuid,$4::uuid) as data',org,view,sale??null,pair??null);
 return row.data;
});
const ids=(pair:InsightPair)=>[pair.a.id,pair.b.id,pair.a.rev,pair.b.rev] as const;
export async function analyzeInsights(user:Identity,org:string,run:string,quote:string){
 const setup=insightConfig();
 if(setup.status!=='ready')return setup.status;
 if(quote!==setup.quote)return 'unavailable';
 const {config}=setup;
 const begin=await scoped(user,async q=>(await q<{state:string}>('select wakaply.insight_begin($1::uuid,$2::uuid) as state',org,run))[0].state);
 if(begin!=='started')return begin==='replay'||begin==='busy'||begin==='rate'?begin:'failure';
 let result:Outcome='failure';
 try{
  const rows=await scoped(user,q=>q<{data:InsightSource}>('select wakaply.insight_capture($1::uuid,$2::uuid) as data',org,run));
  const store:InsightsStore={
   exact:pair=>scoped(user,async q=>(await q<{ok:boolean}>('select wakaply.insight_exact($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid) as ok',org,run,...ids(pair)))[0].ok),
   reserve:(pair,digest)=>scoped(user,async q=>(await q<{outcome:string;ticket:string|null}>(`select * from wakaply.insight_reserve($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid,$7,$8,$9::int,$10::int,$11::numeric,$12::numeric,$13::numeric)`,
    org,run,...ids(pair),config.model,digest,config.input,config.output,config.inputRate,config.outputRate,config.cap))[0]),
   prepare:ticket=>scoped(user,async q=>(await q<{data:unknown}>('select wakaply.insight_prepare($1::uuid,$2::uuid,$3::uuid) as data',org,run,ticket))[0].data),
   settle:(ticket,usage,decision)=>scoped(user,async q=>(await q<{saved:boolean}>('select wakaply.insight_settle($1::uuid,$2::uuid,$3::uuid,$4::int,$5::int,$6,$7) as saved',
    org,run,ticket,usage?.prompt_tokens??null,usage?.completion_tokens??null,decision?.verdict??null,decision?.reason??null))[0].saved),
  };
  result=await runInsights(rows.map(r=>r.data),config,store,fetch);
 }catch{result='failure';}
 try{await scoped(user,q=>q('select wakaply.insight_finish($1::uuid,$2::uuid,$3)',org,run,result));}catch{return 'failure';}
 return result;
}
