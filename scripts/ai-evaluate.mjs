import {open,readFile} from 'node:fs/promises';
import {z} from 'zod';
import {AiError} from '../src/ai/config.ts';
import {evaluate,languageMetrics} from '../src/matching/evaluation.ts';
import {dryRunEvaluation,liveEvaluation,parseEvaluationMode} from '../src/matching/evaluation-run.ts';
import {benchmarkRole,benchmarks} from '../src/matching/fixtures.ts';
import {verdicts} from '../src/matching/domain.ts';
import {matchFictionalPair,offlineMatch,readEvaluationBudget} from '../src/matching/server.ts';

let destination;
const print=async report=>{
 const json=JSON.stringify(report,null,2)+'\n';
 console.log(json.trimEnd()); // keep results visible even if the requested file write fails
 if(destination){await destination.writeFile(json,'utf8');await destination.sync();}
};
try{
 const mode=parseEvaluationMode(process.argv.slice(2));
 if(!mode)throw new Error('usage');
 if(mode.output){
  // Exclusive creation prevents accidental overwrites, including credentials or previous reports.
  try{destination=await open(mode.output,'wx',0o600);}catch{throw new Error('report_destination');}
 }
 const benchmark=mode.benchmark??'original',corpus=benchmarks[benchmark];
 if(mode.kind==='dry-run'||mode.kind==='live'){
  let envFileUnreadable=false;
  try{process.loadEnvFile(new URL('../.env.local',import.meta.url));}
  catch(error){if(error?.code!=='ENOENT')envFileUnreadable=true;}
  if(mode.kind==='dry-run')await print({...await dryRunEvaluation(process.env,readEvaluationBudget,mode.pairId,benchmark),envFileUnreadable});
  else{
   if(envFileUnreadable)throw new AiError('configuration');
   const result=await liveEvaluation(mode.limit,process.env,{readBudget:readEvaluationBudget,match:matchFictionalPair},mode.pairId,benchmark);
   await print(result);if(result.failure)process.exitCode=1;
  }
 }else{
  const baseline=new Map(corpus.map(({id,left,right})=>[id,offlineMatch(left.id,right.id)]));
  const reviewed=mode.kind==='predictions'?z.record(z.string().refine(id=>baseline.has(id)),z.enum(verdicts)).parse(JSON.parse(await readFile(mode.path,'utf8'))):null;
  const pairId=mode.kind==='offline'?mode.pairId:undefined;
  const evaluated=reviewed?corpus.filter(pair=>Object.hasOwn(reviewed,pair.id)):pairId?corpus.filter(pair=>pair.id===pairId):corpus;
  const evaluatedIds=new Set(evaluated.map(pair=>pair.id));
  const predict=id=>reviewed?reviewed[id]:baseline.get(id)?.result.verdict;
  await print({mode:reviewed?'offline imported predictions (provenance unverified)':'offline deterministic baseline (not model accuracy)',
   benchmark,benchmarkRole:benchmarkRole(benchmark),...evaluate(predict,evaluated),perLanguage:languageMetrics(predict,evaluated,corpus),
   usage:{providerCalls:0,inputTokens:0,outputTokens:0,estimatedMeteredCostUsd:null},
   targetPair:pairId??null,coverage:evaluated.length===corpus.length?'full':'incomplete',
   unprocessedPairs:corpus.filter(pair=>!evaluatedIds.has(pair.id)).map(pair=>pair.id),
   proposedUncachedEvaluationCalls:(pairId?evaluated:corpus).filter(pair=>baseline.get(pair.id)?.source==='abstained').length});
 }
}catch(error){
 if(error instanceof AiError){
  try{await print({mode:'live-fictional-evaluation',failure:{code:error.code,stage:'preflight'},liveCalls:0});}
  catch{console.error('Could not save evaluation report.');}
 }else if(error?.message==='report_destination')console.error('Use a writable, new JSON report path. Existing files are never overwritten.');
 else console.error('Evaluation command failed. Use --benchmark original|held-out|blind, --output <new .json>, and the offline, --dry-run or --live mode.');
 process.exitCode=1;
}finally{await destination?.close();}
