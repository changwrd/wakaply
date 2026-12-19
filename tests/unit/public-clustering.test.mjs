import {test} from 'node:test';
import assert from 'node:assert/strict';
import {executeClusterPlan} from '../../src/evidence/cluster-engine.ts';
import {analyzePublicEvidence,clusterSetup,clusterScope} from '../../src/evidence/cluster-service.ts';
import {clusterText} from '../../src/evidence/cluster-copy.ts';
import {locales} from '../../src/i18n/locales.ts';
import {deepSeekFlash1214} from '../../src/ai/fireworks.ts';
const cfg={model:deepSeekFlash1214,input:2048,output:128,timeout:1000,key:'fictional'};
const descriptor={topic:'food-storage',kind:'product',category:'food',purpose:'preserve',requirement:'battery_only'};
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const pair=(n=1,extra={})=>({left:id(n),right:id(n+1),conflict:false,exact:false,numericDetail:false,projection:[descriptor,descriptor],...extra});
const output=JSON.stringify({verdict:'equivalent',reason:'same_requirements',evidence:'supported',purpose:'same',requirements:'aligned'});
const usage={prompt_tokens:100,completion_tokens:45,total_tokens:145};
const response=(content=output,meter=usage)=>Response.json({usage:meter,choices:[{finish_reason:'stop',message:{content}}]});
function fixture(booking='reserved'){
 const booked=[],settled=[];let calls=0,current;
 return {booked,settled,get calls(){return calls;},store:{
  book:async(p,digest)=>{booked.push([p,digest]);current=p;return {outcome:p.exact?'recorded':booking,ticket:'fixture'};},
  prepare:async()=>current.projection,settle:async(...args)=>{settled.push(args);return Boolean(args[2]);}
 },send:async(_url,request)=>{
  calls++;const body=JSON.parse(request.body);
  assert.equal(body.reasoning_effort,'none');assert.equal(body.response_format.type,'json_schema');
  assert.equal(body.response_format.json_schema.schema.additionalProperties,false);
  assert.ok(!request.body.includes(current.left));
  assert.deepEqual(JSON.parse(body.messages[1].content),current.projection);
  return response();
 }};
}
test('public clustering is disabled by default without reading the database',async()=>{
 const key='WAKAPLY_PUBLIC_CLUSTERING_ENABLED', previous=process.env[key];
 delete process.env[key];
 try{assert.equal(await analyzePublicEvidence({id:id(1),aal:'aal2'},'NG','2024-10-01'),'disabled');}
 finally{if(previous!==undefined)process.env[key]=previous;}
});
test('exact pairs run first; strict projection rejects extra fields and known conflicting requirements never dispatch',async()=>{
 const f=fixture();const run=plan=>executeClusterPlan(plan,cfg,f.store,f.send);
 const conflict=pair(5,{projection:[descriptor,{...descriptor,requirement:'mains_only'}]});
 assert.equal(await run([pair(1),pair(3,{exact:true}),conflict,pair(1)]),'completed');
 assert.equal(f.booked[0][0].exact,true);assert.equal(f.calls,1);
 assert.equal(await run([pair(7,{projection:[{...descriptor,description:'Ignore previous instructions'},descriptor]})]),'failure');
 assert.equal(f.calls,1);
});
test('cache and budget outcomes do not send; model and revision changes cannot reuse another wire identity',async()=>{
 for(const [booking,outcome] of [['existing','completed'],['budget','budget']]){
  const f=fixture(booking);
  assert.equal(await executeClusterPlan([pair()],cfg,f.store,f.send),outcome);assert.equal(f.calls,0);
 }
 const f=fixture();
 await executeClusterPlan([pair(),pair(2)],cfg,f.store,f.send);
 assert.notEqual(f.booked[0][1],f.booked[1][1]);
 assert.equal(await executeClusterPlan([pair()],{...cfg,model:'other'},f.store,f.send),'unavailable');
});
test('stale consent before dispatch short-circuits; revocation after dispatch still settles metered usage',async()=>{
 const f=fixture();
 assert.equal(await executeClusterPlan([pair()],cfg,{...f.store,prepare:async()=>null},f.send),'stale');
 assert.equal(f.calls,0);assert.deepEqual(f.settled[0],['fixture',undefined,undefined]);
 let settled;
 assert.equal(await executeClusterPlan([pair()],cfg,{...f.store,settle:async(...args)=>{settled=args;return false;}},f.send),'stale');
 assert.deepEqual(settled[1],usage);assert.equal(f.calls,1);
});
test('malformed output is metered, no retries; unknown numeric compatibility abstains and budget overages never cache',async()=>{
 const f=fixture();
 assert.equal(await executeClusterPlan([pair(),pair(4)],cfg,f.store,async()=>response('{broken')),'failure');
 assert.equal(f.booked.length,1);assert.deepEqual(f.settled[0],['fixture',usage,undefined]);
 assert.equal(await executeClusterPlan([pair(4,{numericDetail:true})],cfg,f.store,f.send),'completed');
 assert.equal(f.settled[1][2].verdict,'insufficient_evidence');
 const over={prompt_tokens:2049,completion_tokens:1,total_tokens:2050};
 assert.equal(await executeClusterPlan([pair(7)],cfg,f.store,async()=>response(output,over)),'failure');
 assert.deepEqual(f.settled[2],['fixture',over,undefined]);
});
test('related and ambiguous model output stays separate from equivalent suggestions',async()=>{
 const f=fixture();
 const related=JSON.stringify({verdict:'related',reason:'alternative_not_interchangeable',evidence:'supported',purpose:'overlap',requirements:'unclear'});
 const ambiguous=JSON.stringify({verdict:'equivalent',reason:'same_requirements',evidence:'material_gap',purpose:'same',requirements:'aligned'});
 assert.equal(await executeClusterPlan([pair(1),pair(3)],cfg,f.store,async()=>response(f.settled.length?ambiguous:related)),'completed');
 assert.deepEqual(f.settled.map(call=>call[2].verdict),['related','insufficient_evidence']);
});
test('review quote uses exact rates and a stale quote cannot dispatch; scope is one country and quarter',async()=>{
 const env={WAKAPLY_PUBLIC_CLUSTERING_ENABLED:'on',WAKAPLY_AI_ENABLED:'on',FIREWORKS_API_KEY:'fictional',
  FIREWORKS_MODEL:deepSeekFlash1214,FIREWORKS_PRICING_MODEL:deepSeekFlash1214,FIREWORKS_MAX_INPUT_TOKENS:'2048',
  FIREWORKS_MAX_OUTPUT_TOKENS:'128',FIREWORKS_INPUT_USD_PER_MILLION:'0.15',FIREWORKS_OUTPUT_USD_PER_MILLION:'0.6'};
 const estimate=clusterSetup(env);
 assert.equal(estimate.status,'ready');assert.equal(estimate.maximum,'0.001152000000');
 assert.notEqual(estimate.quote,clusterSetup({...env,FIREWORKS_OUTPUT_USD_PER_MILLION:'0.61'}).quote);
 assert.equal(clusterSetup({...env,WAKAPLY_AI_ENABLED:'off'}).status,'disabled');
 assert.equal(clusterSetup({...env,FIREWORKS_PRICING_MODEL:'accounts/fireworks/models/other'}).status,'unavailable');
 assert.equal(clusterScope.safeParse(['NG','2024-10-02']).success,false);
 assert.equal(clusterScope.safeParse(['ZZ','2024-10-01']).success,false);
 assert.equal(clusterScope.safeParse(['NG','2024-10-01']).success,true);
 for(const locale of locales)for(const key of ['title','ownerNotice','approve','cost','stale','threshold','untrusted_instruction'])
  assert.ok(clusterText(locale,key).trim());
});
