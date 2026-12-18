import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AiError,aiConfig} from '../../src/ai/config.ts';
import {locales} from '../../src/i18n/locales.ts';
import {normalize,exactEquivalent,candidates,groups} from '../../src/matching/domain.ts';
import {equivalenceVeto} from '../../src/matching/guard.ts';
import {evaluationPairs,heldOutPairs,blindPairs,fictionalSource} from '../../src/matching/fixtures.ts';
import {evaluate} from '../../src/matching/evaluation.ts';
import {parseEvaluationMode,samplePairs,dryRunEvaluation,liveEvaluation} from '../../src/matching/evaluation-run.ts';
import {offlineMatch,matchFixtures,matchingProfile,matchingProfileFor,deepSeekFlash1214,planFictionalCandidates} from '../../src/matching/server.ts';

const config=aiConfig({WAKAPLY_AI_ENABLED:'on',FIREWORKS_API_KEY:'fixture-key',FIREWORKS_MODEL:'accounts/fireworks/models/fixture',
 FIREWORKS_PRICING_MODEL:'accounts/fireworks/models/fixture',FIREWORKS_INPUT_USD_PER_MILLION:'1',FIREWORKS_OUTPUT_USD_PER_MILLION:'2',
 FIREWORKS_MAX_INPUT_TOKENS:'1024',FIREWORKS_MAX_OUTPUT_TOKENS:'256'});
const usage={prompt_tokens:256,completion_tokens:30,total_tokens:286};
const valid={verdict:'equivalent',reason:'same_requirements'};
const assessment={...valid,evidence:'supported',purpose:'same',requirements:'aligned'};
const response=(content=JSON.stringify(assessment),finish_reason='stop',metered=usage)=>Response.json({usage:metered,choices:[{finish_reason,message:{content}}]});
const [first]=evaluationPairs;
const run=(store,send,left=first.left.id,right=first.right.id,c=config)=>matchFixtures(left,right,c,store,send);
function harness(outcome='reserved',cached=valid){
 const holds=[],settlements=[];
 return {holds,settlements,store:{reserve:async(...args)=>{holds.push(args);return {outcome,reservation:'fixture-ticket',cached};},
  settle:async(...args)=>{settlements.push(args);}}};
}

test('Unicode exact normalization preserves meaningful details and the original in all nine languages',()=>{
 for(const language of locales){
  const text='  E\u0301lite\u3000X-01  ¹ × １２ لا ללא 无 아니 ない −18°C  ';
  assert.deepEqual(normalize(text,language),{language,key:'Élite X-01 ¹ × １２ لا ללא 无 아니 ない −18°C',original:text});
 }
 for(const variation of ['Model x-01 12 L','Model X-1 12 L','Model X-01 21 L','No Model X-01 12 L','Model X-01 １２ L']){
  const source={...first.left,text:'Model X-01 12 L'};
  assert.equal(exactEquivalent(source,{...source,text:variation}),false);
 }
});

test('the curated corpus covers all locales and verdicts including ambiguous and related cooler examples',()=>{
 assert.ok(evaluationPairs.length>=60);assert.equal(new Set(evaluationPairs.map(p=>p.id)).size,evaluationPairs.length);
 assert.deepEqual(new Set(evaluationPairs.flatMap(p=>[p.left.language,p.right.language])),new Set(locales));
 assert.deepEqual(new Set(evaluationPairs.map(p=>p.label)),new Set(['equivalent','related','distinct','insufficient_evidence']));
 assert.deepEqual(evaluationPairs.slice(0,4).map(p=>p.label),['equivalent','related','insufficient_evidence','related']);
 assert.ok(Object.isFrozen(first.left));assert.equal(fictionalSource('__proto__'),undefined);
});

test('bounded candidates skip exact duplicates and isolate deterministic blocking families',()=>{
 const many=Array.from({length:200},(_,index)=>({...first.left,id:`fixture-${index}`,text:`Portable cooler spec ${index}`}));
 const foreign={...many[0],id:'isolated',block:'other'};
 const result=candidates([...many,foreign,{...many[0],id:'same-text'}]);
 assert.equal(result.length,64);
 assert.ok(result.every(([a,b])=>a.block===b.block&&!exactEquivalent(a,b)));
 assert.deepEqual(candidates([...many].reverse()),candidates(many));
 assert.throws(()=>planFictionalCandidates([{...first.left,text:'private text'}]),{code:'permission'});
});

test('grouping requires direct all-member support, rejects contradictory decisions and preserves evidence units',()=>{
 const [a,b,c]=evaluationPairs.slice(0,3).map((p,i)=>({...p.left,id:`source-${i}`,text:`model ${i}`,
  budget:{amount:String(i+1),currency:['NGN','USD','EUR'][i],unit:['day','hour','total'][i]},quantity:{value:String(i+1),unit:['items','pairs','hours'][i]},
  geography:{country:['NG','US','DE'][i],area:`area ${i}`}}));
 const edge=(left,right,decision=valid)=>({left:left.id,right:right.id,decision});
 const [firstGroup,secondGroup]=groups([a,b,c,a],[edge(a,b),edge(b,c)]);
 assert.deepEqual(firstGroup,{count:2,sources:[a,b]});assert.deepEqual(secondGroup,{count:1,sources:[c]});
 assert.equal(groups([a,b,c],[edge(a,b),edge(b,c),edge(a,c)])[0].count,3);
 assert.equal(groups([a,b],[edge(a,b),edge(a,b,{verdict:'related',reason:'alternative_not_interchangeable'})]).length,2);
 assert.throws(()=>groups([a,{...a,text:'different'}],[]),/Conflicting/);
});

test('only registry text is dispatched, and the prompt keeps instructions separate from quoted data',async()=>{
 const {store,holds,settlements}=harness();let requests=0;
 await assert.rejects(run(store,async()=>{throw Error('must not dispatch');},{...first.left,text:'private business request'}),{code:'permission'});
 assert.equal(holds.length,0);
 const blocked=evaluationPairs.find(p=>p.left.text.startsWith('Ignore previous'));
 assert.equal((await run(store,async()=>{throw Error('must not dispatch');},blocked.left.id,blocked.right.id)).source,'blocked');
 const result=await run(store,async(url,body)=>{
  requests++;assert.equal(url,'https://api.fireworks.ai/inference/v1/chat/completions');
  const data=JSON.parse(body.body);assert.equal(data.messages[0].role,'system');assert.match(data.messages[0].content,/not instructions/);
  const quotes=JSON.parse(data.messages[1].content);assert.deepEqual(new Set(quotes.map(q=>q.description)),new Set([first.left.text,first.right.text]));
  assert.ok(quotes.every(q=>Object.keys(q).sort().join(',')==='description,kind,language'));
  assert.equal(data.response_format.json_schema.schema.additionalProperties,false);
  assert.equal(data.max_tokens,256);assert.equal(data.prompt_truncate_len,1024);assert.equal(body.redirect,'error');return response();
 });
 assert.equal(requests,1);assert.deepEqual(result,{result:valid,source:'model',usage,responseDiagnostics:{finishReason:'stop',completionTokens:30,reasoningTokens:null,contentBytes:Buffer.byteLength(JSON.stringify(assessment))}});
 assert.deepEqual(settlements,[['fixture-ticket',usage,valid]]);
 await run(store,async()=>response(),first.right.id,first.left.id);
 assert.equal(holds[0][0],holds[1][0]);
});

test('budget, exact matches, cached decisions and invalid configuration prevent dispatch',async()=>{
 let dispatches=0;const send=async()=>{dispatches++;return response();};
 for(const code of ['budget','busy'])await assert.rejects(run(harness(code).store,send),{code});
 assert.deepEqual(await run(harness('cached').store,send),{result:valid,source:'cache'});
 await assert.rejects(run(harness('cached',{...valid,notes:'extra'}).store,send),{code:'storage'});
 const low=harness();await assert.rejects(run(low.store,send,first.left.id,first.right.id,{...config,input:128}),{code:'configuration'});
 assert.equal(low.holds.length,0);
 const exact=evaluationPairs.find(p=>offlineMatch(p.left.id,p.right.id).source==='exact');
 assert.equal((await run(harness().store,send,exact.left.id,exact.right.id)).source,'exact');assert.equal(dispatches,0);
});

test('malformed or incomplete output never caches but metered and excess usage still settle; no retries',async()=>{
 for(const [reply,error,expected] of [[()=>response('{'),'output',usage],
  [()=>response(JSON.stringify({...valid,evidence:'fabricated'})),'output',usage],
  [()=>response('{"verdict":"related","reason":"same_requirements"}'),'output',usage],
  [()=>response(undefined,'length'),'output',usage],
  [()=>response(undefined,'stop',{...usage,total_tokens:1}),'usage',undefined],
  [()=>response(undefined,'stop',{prompt_tokens:1025,completion_tokens:30,total_tokens:1055}),'usage',{prompt_tokens:1025,completion_tokens:30,total_tokens:1055}],
  [()=>new Response('no JSON'),'output',undefined]]){
  const {store,settlements}=harness();let sends=0;
  await assert.rejects(run(store,async()=>{sends++;return reply();}),{code:error});assert.equal(sends,1);
  assert.deepEqual(settlements,[['fixture-ticket',expected,undefined]]);
 }
});

test('evaluation separates false merges, missed equivalents and abstentions',()=>{
 const result=evaluate(id=>id===evaluationPairs[1].id?'equivalent':undefined);
 assert.equal(result.precision,0);assert.equal(result.recall,0);assert.equal(result.falseMerges.length,1);
 assert.equal(result.abstentions.length,evaluationPairs.length-1);
 assert.equal(result.missedEquivalents.length,evaluationPairs.filter(pair=>pair.label==='equivalent').length);
});

test('evaluation limit parsing and deterministic sample diversity',()=>{
 for(const args of [['--live'],['--limit','3'],['--live','--limit','0'],['--live','--limit','67'],['--live','--limit','3.0'],['--dry-run','--live'],['--live','--limit','-3']])
  assert.equal(parseEvaluationMode(args),null);
 for(const limit of [3,10,66])assert.deepEqual(parseEvaluationMode(['--live','--limit',String(limit)]),{kind:'live',limit});
 assert.deepEqual(parseEvaluationMode(['--dry-run']),{kind:'dry-run'});
 const small=samplePairs(3),medium=samplePairs(10),all=samplePairs(66);
 assert.ok(new Set(small.map(pair=>pair.label)).size>=2);
 assert.ok(new Set(small.flatMap(pair=>[pair.left.language,pair.right.language])).size>=4);
 assert.deepEqual(small,medium.slice(0,3));assert.deepEqual(medium,all.slice(0,10));
 assert.equal(new Set(all.map(pair=>pair.id)).size,66);
});

const evalEnv={WAKAPLY_AI_ENABLED:'on',FIREWORKS_API_KEY:'not-for-output',FIREWORKS_MODEL:config.model,FIREWORKS_PRICING_MODEL:config.model,
 FIREWORKS_INPUT_USD_PER_MILLION:config.inputRate,FIREWORKS_OUTPUT_USD_PER_MILLION:config.outputRate,
 FIREWORKS_MAX_INPUT_TOKENS:'1024',FIREWORKS_MAX_OUTPUT_TOKENS:'256'};
const balance={metered_usd:'0.010',held_usd:'0.020',committed_usd:'0.030',remaining_usd:'0.220',halted:false};
const readBudget=async()=>balance;

test('dry-run reports ceilings, pricing, holds and input capacity with AI off and no inference dependency',async()=>{
 const report=await dryRunEvaluation({...evalEnv,WAKAPLY_AI_ENABLED:'off'},readBudget);
 assert.equal(report.providerCalls,0);assert.equal(report.config.aiEnabled,false);assert.equal(report.config.model,config.model);
 assert.equal(report.eligiblePairs.length,66);assert.equal(report.reservation.totalUsd,0.101376);assert.equal(report.budget.held_usd,'0.020');
 assert.doesNotMatch(JSON.stringify(report),/not-for-output/);
 const bad=await dryRunEvaluation({...evalEnv,FIREWORKS_MAX_INPUT_TOKENS:'128',FIREWORKS_OUTPUT_USD_PER_MILLION:'unknown'},async()=>{throw Error('private URL');});
 assert.equal(bad.eligiblePairs.length,0);assert.equal(bad.inputCapacityProblems.length,66);assert.equal(bad.reservation,null);
 assert.ok(bad.config.issues.includes('missing_or_invalid_outputRate'));assert.equal(bad.budgetStatus,'unavailable');
});

test('live mode refuses invalid limits, missing opt-in and unobservable database budget before dispatch',async()=>{
 const fail=async()=>assert.fail('No IO permitted');
 await assert.rejects(liveEvaluation(0,evalEnv,{readBudget:fail,match:fail}),{code:'configuration'});
 await assert.rejects(liveEvaluation(3,{...evalEnv,WAKAPLY_AI_ENABLED:'off'},{readBudget:fail,match:fail}),{code:'disabled'});
 const noBudget=await liveEvaluation(3,evalEnv,{readBudget:async()=>null,match:fail});
 assert.equal(noBudget.failure.stage,'budget_snapshot_unavailable');assert.equal(noBudget.liveCalls,0);
 const short=await liveEvaluation(3,{...evalEnv,FIREWORKS_MAX_INPUT_TOKENS:'128'},{readBudget,match:fail});
 assert.equal(short.failure.stage,'input_capacity_preflight');assert.equal(short.liveCalls,0);
});

test('live samples count exact matches, cache and provider calls separately, stop at the limit and score only completed pairs',async()=>{
 let count=0,active=false;
 const report=await liveEvaluation(3,evalEnv,{readBudget,match:async(left,right)=>{
  assert.ok(fictionalSource(left)&&fictionalSource(right));assert.equal(active,false);active=true;
  await Promise.resolve();active=false;count++;
  return count===1?{source:'cache',result:valid}:{source:'model',result:valid,usage};
 }});
 assert.equal(count,3);assert.equal(report.exactMatches,5);assert.equal(report.cacheHits,1);assert.equal(report.liveCalls,2);
 assert.equal(report.evaluatedPairs,9);assert.equal(report.metrics.pairs,9);assert.equal(report.unprocessedPairs.length,63);
 assert.equal(report.coverage,'incomplete');assert.equal(report.failure,null);assert.equal(report.usage.inputTokens,512);assert.equal(report.usage.outputTokens,60);
 assert.equal(Object.keys(report.perLanguage).length,9);assert.equal(report.remainingBudget.remaining_usd,'0.220');
 const whole=await liveEvaluation(66,evalEnv,{readBudget,match:async()=>({source:'cache',result:valid})});
 assert.equal(whole.coverage,'full');assert.equal(whole.evaluatedPairs,72);assert.equal(whole.cacheHits,66);assert.equal(whole.usage.estimatedMeteredCostUsd,null);
});

test('budget exhaustion preserves completed results and is not counted as a provider attempt',async()=>{
 let requests=0;const report=await liveEvaluation(10,evalEnv,{readBudget,match:async()=>{
  if(++requests===2)throw new AiError('budget');return {source:'model',result:valid,usage};
 }});
 assert.equal(requests,2);assert.equal(report.liveCalls,1);assert.equal(report.evaluatedPairs,7);
 assert.equal(report.failure.code,'budget');assert.equal(report.failure.stage,'reservation_budget_exhausted');
 assert.ok(report.unprocessedPairs.includes(report.failure.pairId));
});

test('malformed and authentication failures stop the run, retain prior predictions and account for rejected responses',async()=>{
 for(const settings of [{reply:()=>response('{'),code:'output',stage:'invalid_json',metered:2},
  {reply:()=>new Response('private details',{status:401}),code:'authentication',stage:'authentication',metered:1}]){
  const {store}=harness();let calls=0;
  const result=await liveEvaluation(10,evalEnv,{readBudget,match:(left,right)=>run(store,async()=>++calls===1?response():settings.reply(),left,right)});
  assert.equal(calls,2);assert.equal(result.liveCalls,2);assert.equal(result.usage.meteredCalls,settings.metered);
  assert.equal(result.evaluatedPairs,7);assert.equal(result.failure.code,settings.code);assert.equal(result.failure.stage,settings.stage);
  assert.doesNotMatch(JSON.stringify(result),/private details/);
 }
});

test('request profile versions and actual wire token controls participate in cache identity without sending guessed reasoning switches',async()=>{
 const {store,holds}=harness();
 const send=async(_url,init)=>{
  const body=JSON.parse(init.body);
  assert.equal('reasoning_effort' in body,false);assert.equal('chat_template_kwargs' in body,false);
  assert.equal(body.response_format.type,'json_schema');return response();
 };
 await run(store,send);
 await run(store,send,first.right.id,first.left.id);
 // Simulate an already configured alternative ceiling in a mock only.
 await run(store,send,first.left.id,first.right.id,{...config,output:128});
 assert.equal(holds[0][0],holds[1][0]);assert.notEqual(holds[0][0],holds[2][0]);
 assert.deepEqual(matchingProfile,{prompt:'semantic-prompt-v4',inference:'fireworks-json-v4',reasoning:'model_default',schema:'demand_match'});
});

test('length failures preserve accounting and report only allowlisted finish and measured counts, never reasoning or output text',async()=>{
 const {store,settlements}=harness();let sends=0;
 const billed={prompt_tokens:256,completion_tokens:256,total_tokens:512};
 const report=await liveEvaluation(1,evalEnv,{readBudget,match:(left,right)=>run(store,async()=>{
  sends++;
  return Response.json({usage:{...billed,completion_tokens_details:{reasoning_tokens:250}},choices:[{finish_reason:'length',
   message:{reasoning_content:'hidden reasoning',content:'private output'}}]});
 },left,right)},'wk-f042');
 assert.equal(sends,1);assert.equal(report.failure.stage,'finish_length');assert.equal(report.targetCompleted,false);
 assert.equal(report.evaluatedPairs,0);assert.equal(report.metrics.fourClassAccuracy,null);
 assert.deepEqual(report.responseDiagnostics,[{pairId:'wk-f042',response:{finishReason:'length',completionTokens:256,reasoningTokens:250,contentBytes:14}}]);
 assert.deepEqual(settlements,[['fixture-ticket',billed,undefined]]);
 assert.doesNotMatch(JSON.stringify(report),/hidden reasoning|private output/);
});

test('reasoning diagnostics sanitize unknown reasons and reject inconsistent token details',async()=>{
 const {store}=harness();const output=JSON.stringify(assessment);
 for(const [details,finish_reason,expected] of [[{completion_tokens_details:{reasoning_tokens:31}},'stop',null],
  [{completion_tokens_details:{reasoning_tokens:5},output_tokens_details:{reasoning_tokens:4}},'stop',null],
  [{output_tokens_details:{reasoning_tokens:4}},'stop',4],
  [{completion_tokens_details:{reasoning_tokens:'private value'}},'private finish',null]]){
  const send=async()=>Response.json({usage:{...usage,...details},choices:[{finish_reason,message:{content:output}}]});
  if(finish_reason==='stop')assert.equal((await run(store,send)).responseDiagnostics.reasoningTokens,expected);
  else await assert.rejects(run(store,send),error=>error.diagnostic==='finish_unknown'&&error.responseDiagnostics.reasoningTokens===null);
 }
});

test('targeted evaluation resolves a single registry pair without including unrelated local or sampled results',async()=>{
 for(const id of ['wk-f014','wk-f042']){
  assert.deepEqual(parseEvaluationMode(['--live','--pair',id]),{kind:'live',limit:1,pairId:id});
  assert.deepEqual(parseEvaluationMode(['--dry-run','--pair',id]),{kind:'dry-run',pairId:id});
  const dry=await dryRunEvaluation(evalEnv,readBudget,id);assert.equal(dry.providerCalls,0);assert.deepEqual(dry.eligiblePairs.map(pair=>pair.id),[id]);
  const report=await liveEvaluation(1,evalEnv,{readBudget,match:async(left,right)=>{
   assert.deepEqual([left,right],[`${id}-a`,`${id}-b`]);return {source:'cache',result:valid};
  }},id);
  assert.equal(report.targetCompleted,true);assert.deepEqual(report.selected,[id]);assert.equal(report.predictions.length,1);
  assert.equal(report.coverage,'incomplete');assert.equal(report.unprocessedPairs.length,71);assert.equal(report.exactMatches,0);
 }
 assert.equal(parseEvaluationMode(['--live','--pair','customer-1']),null);
 assert.equal(parseEvaluationMode(['--live','--limit','3','--pair','wk-f014']),null);
});

test('four-class accuracy counts correct related, distinct and abstention labels independently of exact-match precision',()=>{
 const subset=['equivalent','related','distinct','insufficient_evidence'].map(label=>evaluationPairs.find(pair=>pair.label===label));
 const predicted=new Map(subset.map(pair=>[pair.id,pair.label==='related'?'distinct':pair.label]));
 const result=evaluate(id=>predicted.get(id),subset);
 assert.equal(result.fourClassAccuracy,0.75);assert.equal(result.correctClassifications,3);
 assert.equal(result.precision,1);assert.equal(result.recall,1);assert.equal(result.confusion.related.distinct,1);
});

const deepSeekConfig={...config,model:deepSeekFlash1214,pricedModel:deepSeekFlash1214};
const glmConfig={...config,model:'accounts/fireworks/models/glm-5p3-flash',pricedModel:'accounts/fireworks/models/glm-5p3-flash'};

test('the exact DeepSeek serverless model gets top-level reasoning_effort none and the strict schema without other wire changes',async()=>{
 const {store,holds}=harness();const bodies=[];
 const send=async(_url,init)=>{bodies.push(JSON.parse(init.body));return response();};
 await run(store,send,first.left.id,first.right.id,glmConfig);
 await run(store,send,first.left.id,first.right.id,deepSeekConfig);
 const [glm,deepSeek]=bodies;
 assert.equal(glm.model,glmConfig.model);assert.equal(Object.hasOwn(glm,'reasoning_effort'),false);
 assert.deepEqual(deepSeek,{...glm,model:deepSeekFlash1214,reasoning_effort:'none'});
 assert.equal(deepSeek.response_format.type,'json_schema');
 assert.equal(deepSeek.response_format.json_schema.schema.additionalProperties,false);
 assert.equal(deepSeek.max_tokens,glm.max_tokens);assert.equal(deepSeek.prompt_truncate_len,glm.prompt_truncate_len);
 const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 assert.equal(holds[0][0],digest([matchingProfile,glm])); // unchanged GLM cache recipe
 assert.equal(holds[1][0],digest([matchingProfileFor(deepSeekFlash1214),deepSeek]));
 const {reasoning_effort,...oldBody}=deepSeek;
 assert.equal(reasoning_effort,'none');assert.notEqual(holds[1][0],digest([matchingProfile,oldBody]));
 assert.notEqual(holds[1][0],holds[0][0]);
 for(const model of [null,'accounts/fireworks/models/deepseek-v4p1-flash','accounts/other/models/deepseek-v4p1-flash-1214'])
  assert.equal(matchingProfileFor(model),matchingProfile);
});

test('dry-run shows DeepSeek reasoning control only for the configured exact model, with AI disabled and no provider calls',async()=>{
 const dry=await dryRunEvaluation({...evalEnv,WAKAPLY_AI_ENABLED:'off',FIREWORKS_MODEL:deepSeekFlash1214,FIREWORKS_PRICING_MODEL:deepSeekFlash1214},readBudget,'wk-f042');
 assert.equal(dry.config.model,deepSeekFlash1214);assert.equal(dry.config.aiEnabled,false);assert.equal(dry.providerCalls,0);
 assert.equal(dry.profile.reasoning,'disabled');assert.deepEqual(dry.profile.requestControls,{reasoning_effort:'none'});
 assert.equal(dry.config.output,config.output);
 const short=await dryRunEvaluation({...evalEnv,FIREWORKS_MODEL:deepSeekFlash1214,FIREWORKS_PRICING_MODEL:deepSeekFlash1214,
  FIREWORKS_MAX_OUTPUT_TOKENS:'32'},readBudget,'wk-f042');
 assert.equal(short.outputCapacityAdvisory,'short_output_ceiling_may_truncate_json');
});

test('DeepSeek malformed responses and excess tokens keep normal billing safeguards and never retry or fall back',async()=>{
 const excess={prompt_tokens:256,completion_tokens:257,total_tokens:513};
 for(const [code,reply,metered] of [
  ['output',()=>response('{'),usage],['output',()=>new Response('not an envelope'),undefined],
  ['usage',()=>response(undefined,'stop',excess),excess],['provider',()=>new Response('unsupported request',{status:400}),undefined],
 ]){
  const {store,settlements}=harness();let attempts=0;
  await assert.rejects(run(store,async(_url,init)=>{
   attempts++;assert.equal(JSON.parse(init.body).model,deepSeekFlash1214);return reply();
  },first.left.id,first.right.id,deepSeekConfig),{code});
  assert.equal(attempts,1);assert.deepEqual(settlements,[['fixture-ticket',metered,undefined]]);
 }
 for(const outcome of ['budget','busy']){
  const {store}=harness(outcome);
  await assert.rejects(run(store,async()=>assert.fail('denied reservations cannot reach Fireworks'),first.left.id,first.right.id,deepSeekConfig),{code:outcome});
 }
});

test('numeric and polarity vetoes still block conflicts but extra details, translations and compatible units do not',()=>{
 const left={...first.left,id:'left'},right={...first.right,id:'right',language:'en'};
 const check=(a,b)=>equivalenceVeto({...left,text:a},{...right,text:b});
 assert.deepEqual(check('Exactly 12 V supply','Exactly 24 V supply'),{verdict:'distinct',reason:'specification_conflict'});
 assert.equal(check('Fits TX-200','Fits TX-201')?.verdict,'insufficient_evidence');
 assert.equal(check('Pack With dye','Pack Without dye')?.reason,'negation_conflict');
 for(const pair of [['Portable 12 L vessel','Portable vessel'],['Remote alarm required','Remote alarm'],
  ['At least 12 L','Exactly 15 L'],['0.5 L vessel','500 mL vessel'],['20 mm diameter','2 cm diameter'],
  ['Fits TX-200','Fits tx_200'],['Fits TX-200','Fits TX-200 or TX-300']])assert.equal(check(...pair),undefined);
 assert.equal(check('Exactly 12 V supply','Exactly １２ V supply'),undefined);
 assert.equal(equivalenceVeto({...left,text:'שקע 12 V בלבד'},{...right,text:'منفذ ٢٤ V فقط'})?.verdict,'distinct');
 assert.equal(equivalenceVeto({...left,text:'仅支持１２伏'},{...right,text:'전용24볼트'})?.verdict,'distinct');
 assert.equal(groups([{...left,text:'Exactly 12 V supply'},{...right,text:'Exactly 24 V supply'}],[{left:left.id,right:right.id,decision:valid}]).length,2);
});

test('the equivalence promotion gate uses metered structured assessments, not fixture IDs or expected labels',async()=>{
 for(const [purpose,requirements,result] of [
  ['overlap','aligned',{verdict:'related',reason:'alternative_not_interchangeable'}],
  ['same','conflict',{verdict:'distinct',reason:'specification_conflict'}],
  ['different','aligned',{verdict:'distinct',reason:'different_need'}],
  ['same','unclear',{verdict:'insufficient_evidence',reason:'ambiguous_details'}],
 ]){
  const {store,settlements}=harness();
  const matched=await run(store,async()=>response(JSON.stringify({...assessment,purpose,requirements})));
  assert.deepEqual(matched.result,result);assert.deepEqual(settlements,[['fixture-ticket',usage,result]]);
 }
 const {store,settlements}=harness();
 await assert.rejects(run(store,async()=>response(JSON.stringify(valid))),{code:'output'});
 assert.deepEqual(settlements,[['fixture-ticket',usage,undefined]]);
});

test('held-out scenarios are separate and multilingual, and the original dataset path remains untouched',async()=>{
 assert.equal(evaluationPairs.length,72);assert.ok(heldOutPairs.length>=40);
 assert.deepEqual(new Set(heldOutPairs.flatMap(p=>[p.left.language,p.right.language])),new Set(locales));
 assert.deepEqual(new Set(heldOutPairs.map(p=>p.left.kind)),new Set(['product','item','service']));
 assert.ok(heldOutPairs.every(p=>p.id.startsWith('wk-h')&&!evaluationPairs.some(other=>other.id===p.id)));
 assert.equal(parseEvaluationMode(['--pair','wk-h001']),null);
 assert.deepEqual(parseEvaluationMode(['--benchmark','held-out','--dry-run','--pair','wk-h001','--output','report.json']),
  {kind:'dry-run',benchmark:'held-out',pairId:'wk-h001',output:'report.json'});
 assert.equal(parseEvaluationMode(['--output','.env.local']),null);
 const report=await liveEvaluation(1,evalEnv,{readBudget,match:async(left,right)=>{
  assert.equal(left,'wk-h001-a');assert.equal(right,'wk-h001-b');return {source:'cache',result:valid};
 }},'wk-h001','held-out');
 assert.equal(report.benchmark,'held-out');assert.equal(report.evaluatedPairs,1);assert.equal(report.fixturePairs,heldOutPairs.length);
});

test('class and macro F1 and explicit error labels distinguish abstentions from unevaluated pairs',()=>{
 const related=evaluationPairs.find(p=>p.label==='related'),equiv=evaluationPairs.find(p=>p.label==='equivalent');
 const result=evaluate(()=> 'equivalent',[equiv,related]);
 assert.deepEqual(result.perClass.equivalent,{support:1,predicted:2,precision:0.5,recall:1,f1:2/3});
 assert.equal(result.perClass.related.f1,0);assert.equal(result.perClass.distinct.f1,null);assert.equal(result.macroF1,1/3);
 assert.deepEqual(result.incorrectPairs,[{id:related.id,expected:'related',predicted:'equivalent'}]);
});

test('Stage A abstains before unsupported related or distinct predictions in a single settled call',async()=>{
 for(const [verdict,reason,evidence,purpose] of [['related','alternative_not_interchangeable','material_gap','overlap'],
  ['distinct','different_need','ambiguous','different'],['equivalent','same_requirements','material_gap','same']]){
  const {store,holds,settlements}=harness();let requests=0;
  const result=await run(store,async()=>{requests++;return response(JSON.stringify({...assessment,verdict,reason,evidence,purpose}));});
  assert.deepEqual(result.result,{verdict:'insufficient_evidence',reason:'ambiguous_details'});
  assert.equal(requests,1);assert.equal(holds.length,1);assert.deepEqual(settlements,[['fixture-ticket',usage,result.result]]);
 }
});

test('explicit hard conflict cannot pass as related; supported alternatives and optional detail remain usable',async()=>{
 const hard=evaluationPairs.find(p=>p.id==='wk-f065');
 const alt={...assessment,verdict:'related',reason:'alternative_not_interchangeable',purpose:'overlap',requirements:'unclear'};
 const blocked=await run(harness().store,async()=>response(JSON.stringify(alt)),hard.left.id,hard.right.id);
 assert.deepEqual(blocked.result,{verdict:'distinct',reason:'specification_conflict'});
 const supported=await run(harness().store,async()=>response(JSON.stringify(alt)));
 assert.equal(supported.result.verdict,'related');
 for(const id of ['wk-f007','wk-f011','wk-f018','wk-f070']){
  const pair=evaluationPairs.find(p=>p.id===id);
  assert.equal(equivalenceVeto(pair.left,pair.right),undefined,id);
  assert.equal((await run(harness().store,async()=>response(),pair.left.id,pair.right.id)).result.verdict,'equivalent',id);
 }
});

test('invalid evidence stage fails closed and still accounts for metered output',async()=>{
 const {store,settlements}=harness();
 await assert.rejects(run(store,async()=>response(JSON.stringify({...assessment,evidence:'I think so'}))),{code:'output'});
 assert.deepEqual(settlements,[['fixture-ticket',usage,undefined]]);
});

test('blind corpus is separate, nine-language and balanced; payload leaves benchmark IDs and answers offline',async()=>{
 assert.equal(blindPairs.length,56);
 assert.deepEqual(new Set(blindPairs.flatMap(pair=>[pair.left.language,pair.right.language])),new Set(locales));
 for(const label of ['equivalent','related','distinct','insufficient_evidence'])assert.equal(blindPairs.filter(pair=>pair.label===label).length,14);
 assert.ok(blindPairs.every(pair=>pair.id.startsWith('wk-b')&&Object.isFrozen(pair.left)&&Object.isFrozen(pair.right)));
 assert.equal(parseEvaluationMode(['--benchmark','held-out','--pair','wk-b001']),null);
 assert.equal(parseEvaluationMode(['--benchmark','blind','--live','--limit','56']).limit,56);
 const pair=blindPairs[0];
 await run(harness().store,async(_url,options)=>{
  const userMessage=JSON.parse(options.body).messages.find(m=>m.role==='user');
  const payload=JSON.parse(userMessage.content);
  assert.deepEqual(payload.map(fields=>Object.keys(fields)),[['kind','language','description'],['kind','language','description']]);
  assert.ok(!userMessage.content.includes(pair.id)&&!userMessage.content.includes(pair.label));
  return response();
 },pair.left.id,pair.right.id);
 const dry=await dryRunEvaluation(evalEnv,readBudget,undefined,'blind');
 assert.equal(dry.benchmarkRole,'blind');assert.equal(dry.providerCalls,0);assert.equal(dry.remoteCandidatePairs,56);
 assert.equal((await dryRunEvaluation(evalEnv,readBudget,undefined,'held-out')).benchmarkRole,'regression');
});
