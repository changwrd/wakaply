import {aiConfig,AiError,inspectAiConfig,type AiConfig} from '../ai/config.ts';
import type {Usage} from '../ai/fireworks.ts';
import type {Decision} from './domain.ts';
import {evaluate,languageMetrics} from './evaluation.ts';
import {benchmarkRole,benchmarks,evaluationPairs,type Benchmark} from './fixtures.ts';
import {fixtureInputFloor,matchingProfileFor,MatchFailure,offlineMatch,type LedgerSnapshot,type MatchDiagnostics,type MatchResult} from './server.ts';

type Pair=typeof evaluationPairs[number];
type Mode=({kind:'offline';pairId?:string}|{kind:'predictions';path:string}|{kind:'dry-run';pairId?:string}|{kind:'live';limit:number;pairId?:string})&
 {benchmark?:Benchmark;output?:string};
const byPairId=(id:string,benchmark:Benchmark)=>benchmarks[benchmark].find(pair=>pair.id===id);
function targetScope(pairId?:string,benchmark:Benchmark='original'){
 if(pairId===undefined)return benchmarks[benchmark];
 const pair=byPairId(pairId,benchmark);if(!pair)throw new AiError('configuration');return [pair];
}
export function parseEvaluationMode(raw:string[]):Mode|null{
 const args:string[]=[];let benchmark:Benchmark|undefined,output:string|undefined;
 for(let i=0;i<raw.length;i++){
  if(raw[i]==='--benchmark'){
   const value=raw[++i];if(benchmark||(value!=='original'&&value!=='held-out'&&value!=='blind'))return null;benchmark=value;
  }else if(raw[i]==='--output'){
   const value=raw[++i];if(output||!value||value.startsWith('--')||!value.toLowerCase().endsWith('.json'))return null;output=value;
  }else args.push(raw[i]);
 }
 const parsed=coreMode(args,benchmark??'original');
 return parsed?{...parsed,...(benchmark?{benchmark}:{}),...(output?{output}:{})}:null;
}
function coreMode(args:string[],benchmark:Benchmark):Mode|null{
 if(!args.length)return {kind:'offline'};
 if(args.length===1&&args[0]==='--dry-run')return {kind:'dry-run'};
 if(args.length===2&&args[0]==='--predictions'&&args[1]&&!args[1].startsWith('--'))return {kind:'predictions',path:args[1]};
 if(args.length===3&&args[0]==='--live'&&args[1]==='--limit'&&/^[1-9]\d?$/.test(args[2])&&Number(args[2])<=remotePairs(benchmark).length)
  return {kind:'live',limit:Number(args[2])};
 if(args.length===2&&args[0]==='--pair'&&byPairId(args[1],benchmark))return {kind:'offline',pairId:args[1]};
 if(args.length===3&&args[1]==='--pair'&&byPairId(args[2],benchmark)){
  if(args[0]==='--dry-run')return {kind:'dry-run',pairId:args[2]};
  if(args[0]==='--live')return {kind:'live',limit:1,pairId:args[2]};
 }
 return null;
}
const locals=Object.values(benchmarks).flat().flatMap(pair=>{
 const check=offlineMatch(pair.left.id,pair.right.id);
 return check.source==='abstained'?[]:[{pair,source:check.source,result:check.result}];
});
const localIds=new Set<string>(locals.map(entry=>entry.pair.id));
const remotePairs=(benchmark:Benchmark)=>benchmarks[benchmark].filter(pair=>!localIds.has(pair.id));
const languagesOf=(pair:Pair)=>[...new Set([pair.left.language,pair.right.language])];
export function samplePairs(limit:number,benchmark:Benchmark='original'){
 const remaining=remotePairs(benchmark),results:Pair[]=[];
 const seenLanguages=new Map<string,number>(),seenLabels=new Map<string,number>(),seenFamilies=new Map<string,number>();
 const score=(p:Pair)=>4*languagesOf(p).reduce((sum,language)=>sum+1/(1+(seenLanguages.get(language)??0)),0)
  +5/(1+(seenLabels.get(p.label)??0))+2/(1+(seenFamilies.get(p.left.block)??0));
 while(remaining.length&&results.length<limit){
  // Equal scores retain the stable corpus ID order. Gold labels only balance the sample, never the prompt.
  let best=0;for(let i=1;i<remaining.length;i++)if(score(remaining[i])>score(remaining[best]))best=i;
  const [pick]=remaining.splice(best,1);results.push(pick);
  for(const language of languagesOf(pick))seenLanguages.set(language,(seenLanguages.get(language)??0)+1);
  seenLabels.set(pick.label,(seenLabels.get(pick.label)??0)+1);
  seenFamilies.set(pick.left.block,(seenFamilies.get(pick.left.block)??0)+1);
 }
 return results;
}
const usd=(tokens:number,rate:string)=>tokens*Number(rate)/1_000_000;
const rounded=(value:number)=>Number(value.toFixed(12));
function estimate(config:Pick<AiConfig,'input'|'output'|'inputRate'|'outputRate'>,count:number){
 const perPair=usd(config.input,config.inputRate)+usd(config.output,config.outputRate);
 return {perPairUsd:rounded(perPair),totalUsd:rounded(perPair*count)};
}

type BudgetReader=(cap:string)=>Promise<LedgerSnapshot|null>;
async function ledger(read:BudgetReader,cap:string){
 try{return await read(cap);}catch{return null;}
}
function eligibility(input:number|null,pairs:readonly Pair[]){
 const withCapacity=pairs.map(pair=>({id:pair.id,languages:languagesOf(pair),inputPreflight:fixtureInputFloor(pair.left.id,pair.right.id)}));
 return {eligiblePairs:withCapacity.filter(pair=>input!==null&&input>=pair.inputPreflight),
  inputCapacityProblems:input===null?[]:withCapacity.filter(pair=>input<pair.inputPreflight)};
}
export async function dryRunEvaluation(env:NodeJS.ProcessEnv,read:BudgetReader,pairId?:string,benchmark:Benchmark='original'){
 const scope=targetScope(pairId,benchmark),targets=scope.filter(pair=>!localIds.has(pair.id));
 const config=inspectAiConfig(env),capacity=eligibility(config.input,targets);
 const profile=matchingProfileFor(config.model);
 const billable=config.input!==null&&config.output!==null&&config.inputRate&&config.outputRate&&config.pricedModel===config.model&&config.model;
 const reservation=billable?estimate({input:config.input!,output:config.output!,inputRate:config.inputRate!,outputRate:config.outputRate!},capacity.eligiblePairs.length):null;
 const budget=config.cap?await ledger(read,config.cap):null;
 return {mode:'dry-run',benchmark,benchmarkRole:benchmarkRole(benchmark),targetPair:pairId??null,profile,providerCalls:0,config,fixturePairs:benchmarks[benchmark].length,remoteCandidatePairs:targets.length,
  exactMatches:locals.filter(entry=>entry.source==='exact'&&scope.includes(entry.pair)).length,
  localAbstentions:locals.filter(entry=>entry.source==='blocked'&&scope.includes(entry.pair)).length,
  ...capacity,reservation,budget,budgetStatus:budget?'available':'unavailable',
  outputCapacityAdvisory:config.output!==null&&config.output<=32
   ?('requestControls' in profile?'short_output_ceiling_may_truncate_json':'short_output_ceiling_may_truncate_reasoning_or_json'):null,
  budgetWarning:budget&&reservation&&reservation.totalUsd>Number(budget.remaining_usd)?'full_uncached_plan_exceeds_remaining_budget':null};
}

type LiveDependencies={readBudget:BudgetReader;match:(left:string,right:string)=>Promise<MatchResult>};
type Prediction={pairId:string;verdict:Decision['verdict'];reason:Decision['reason'];source:MatchResult['source']};
export async function liveEvaluation(limit:number,env:NodeJS.ProcessEnv,deps:LiveDependencies,pairId?:string,benchmark:Benchmark='original'){
 if(!Number.isSafeInteger(limit)||limit<1||limit>remotePairs(benchmark).length||(pairId!==undefined&&limit!==1))throw new AiError('configuration');
 const corpus=benchmarks[benchmark],scope=targetScope(pairId,benchmark);
 const config=aiConfig(env); // fail before a database or provider call when disabled or misconfigured
 const selected=pairId?scope.filter(pair=>!localIds.has(pair.id)):samplePairs(limit,benchmark);
 const startingBudget=selected.length?await ledger(deps.readBudget,config.cap):null;
 const predictions:Prediction[]=locals.filter(entry=>scope.includes(entry.pair)).map(({pair,result,source})=>({pairId:pair.id,...result,source}));
 const responseDiagnostics:{pairId:string;response:MatchDiagnostics}[]=[];
 const insufficient=selected.find(pair=>fixtureInputFloor(pair.left.id,pair.right.id)>config.input);
 let failure:{code:string;stage:string;pairId?:string}|null=selected.length&&!startingBudget?{code:'storage',stage:'budget_snapshot_unavailable'}:
  insufficient?{code:'configuration',stage:'input_capacity_preflight',pairId:insufficient.id}:null;
 let liveCalls=0,cacheHits=0,meteredCalls=0,inputTokens=0,outputTokens=0,settlementFailures=0;
 const recordUsage=(usage:Usage|undefined)=>{
  if(!usage)return;meteredCalls++;inputTokens+=usage.prompt_tokens;outputTokens+=usage.completion_tokens;
 };
 if(!failure)for(const pair of selected){
  try{
   const answer=await deps.match(pair.left.id,pair.right.id);
   if(answer.source==='model'){
    liveCalls++;recordUsage(answer.usage);
    responseDiagnostics.push({pairId:pair.id,response:answer.responseDiagnostics});
   }
   else if(answer.source==='cache')cacheHits++;
   predictions.push({pairId:pair.id,...answer.result,source:answer.source});
  }catch(error){
   if(error instanceof MatchFailure){
    liveCalls++;recordUsage(error.usage);if(!error.settled)settlementFailures++;
    if(error.responseDiagnostics)responseDiagnostics.push({pairId:pair.id,response:error.responseDiagnostics});
   }
   const code=error instanceof AiError?error.code:'storage';
   failure={code,stage:error instanceof MatchFailure?error.diagnostic:code==='budget'?'reservation_budget_exhausted':
    code==='busy'?'reservation_in_flight':'evaluation_stopped',pairId:pair.id};break;
  }
 }
 const remainingBudget=startingBudget?await ledger(deps.readBudget,config.cap):null;
 if(startingBudget&&!remainingBudget&&!failure)failure={code:'storage',stage:'remaining_budget_unavailable'};
 const byId=new Map(predictions.map(p=>[p.pairId,p.verdict]));
 const evaluated=corpus.filter(pair=>byId.has(pair.id)),unprocessed=corpus.filter(pair=>!byId.has(pair.id)).map(pair=>pair.id);
 const metrics=evaluate(id=>byId.get(id),evaluated);
 const semanticMetrics=evaluate(id=>byId.get(id),evaluated.filter(pair=>!localIds.has(pair.id)));
 return {mode:'live-fictional-evaluation',benchmark,benchmarkRole:benchmarkRole(benchmark),model:config.model,profile:matchingProfileFor(config.model),targetPair:pairId??null,
  targetCompleted:pairId?byId.has(pairId):null,coverage:unprocessed.length?'incomplete':'full',fixturePairs:corpus.length,
  selectionLimit:limit,selected: selected.map(pair=>pair.id),evaluatedPairs:evaluated.length,unprocessedPairs:unprocessed,
  exactMatches:predictions.filter(p=>p.source==='exact').length,localAbstentions:predictions.filter(p=>p.source==='blocked').length,
  liveCalls,cacheHits,predictions,metrics,semanticMetrics,perLanguage:languageMetrics(id=>byId.get(id),evaluated,corpus),
  usage:{meteredCalls,unmeteredCalls:liveCalls-meteredCalls,inputTokens,outputTokens,
   estimatedMeteredCostUsd:meteredCalls?rounded(usd(inputTokens,config.inputRate)+usd(outputTokens,config.outputRate)):null,settlementFailures},
  startingBudget,remainingBudget,responseDiagnostics,failure};
}
