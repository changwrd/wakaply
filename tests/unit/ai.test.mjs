import test from 'node:test';
import assert from 'node:assert/strict';
import {aiConfig} from '../../src/ai/config.ts';
import {runCheck} from '../../src/ai/service.ts';
import {diagnosticMode,formatDiagnostic} from '../../src/ai/diagnostics.ts';

const model='accounts/fireworks/models/mock-model';
const env={WAKAPLY_AI_ENABLED:'on',FIREWORKS_API_KEY:'mock-secret',FIREWORKS_MODEL:model,FIREWORKS_PRICING_MODEL:model,
 FIREWORKS_INPUT_USD_PER_MILLION:'0.50',FIREWORKS_OUTPUT_USD_PER_MILLION:'1.50'};
const config=aiConfig(env);
const usage={prompt_tokens:65,completion_tokens:10,total_tokens:75};
const reply=(content='{"category":"food"}',tokens=usage)=>Response.json({usage:tokens,choices:[{finish_reason:'stop',message:{content}}]});
const harness=(outcome='reserved')=>{
 const writes=[];
 return {writes,store:{category:async()=>'food',reserve:async()=>({outcome,reservation:'mock-ticket'}),settle:async(...args)=>{writes.push(args);}}};
};

test('AI is opt-in and rejects missing, zero or mismatched pricing without disclosing credentials',()=>{
 assert.throws(()=>aiConfig({...env,WAKAPLY_AI_ENABLED:undefined}),{code:'disabled'});
 assert.equal(aiConfig({...env,WAKAPLY_AI_ENABLED:undefined},false).cap,'0.25');
 for(const patch of [{FIREWORKS_PRICING_MODEL:'accounts/fireworks/models/other'},{FIREWORKS_INPUT_USD_PER_MILLION:'0'},
  {FIREWORKS_OUTPUT_USD_PER_MILLION:undefined},{WAKAPLY_AI_CAP_USD:'0.26'},{FIREWORKS_MAX_INPUT_TOKENS:'1'}]){
  assert.throws(()=>aiConfig({...env,...patch}),{message:'Wakaply AI: configuration'});
 }
});

test('the single request uses the Fireworks API, a schema and fixed sanitized data; accounts for validated usage',async()=>{
 const {store,writes}=harness();let request;
 assert.deepEqual(await runCheck(config,store,async(url,options)=>{request={url,options};return reply();}),{category:'food',cached:false});
 assert.equal(request.url,'https://api.fireworks.ai/inference/v1/chat/completions');
 assert.equal(request.options.headers.Authorization,'Bearer mock-secret');assert.equal(request.options.redirect,'error');
 assert.ok(!request.options.body.includes('mock-secret'));
 const body=JSON.parse(request.options.body);
 assert.equal(body.max_tokens,32);assert.equal(body.prompt_truncate_len,256);assert.equal(body.n,1);
 assert.deepEqual(body.messages,[{role:'user',content:'Return a JSON object with category set to "food".'}]);
 assert.equal(body.response_format.type,'json_schema');assert.equal(body.response_format.json_schema.schema.additionalProperties,false);
 assert.deepEqual(writes,[['mock-ticket',usage,true]]);
});

test('malformed JSON, extra fields, wrong categories and invalid usage fail without caching',async()=>{
 for(const value of ['{invalid','{"category":"food","private":"never store"}','{"category":"home"}']){
  const {store,writes}=harness();await assert.rejects(runCheck(config,store,async()=>reply(value)),{code:'output'});
  assert.deepEqual(writes,[['mock-ticket',usage,false]]);
 }
 const {store,writes}=harness();
 await assert.rejects(runCheck(config,store,async()=>reply(undefined,{...usage,total_tokens:0})),{code:'usage'});
 assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
 const beyond={prompt_tokens:300,completion_tokens:10,total_tokens:310};
 await assert.rejects(runCheck(config,store,async()=>reply(undefined,beyond)),{code:'usage'});
 assert.deepEqual(writes.at(-1),['mock-ticket',beyond,false]);
});

test('authentication failures are sanitized and not retried; billing stays unknown',async()=>{
 const {store,writes}=harness();let calls=0;
 await assert.rejects(runCheck(config,store,async()=>{calls++;return new Response('credential details',{status:401});}),{message:'Wakaply AI: authentication'});
 assert.equal(calls,1);assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
});

test('timeouts abort streaming response reads and do not retry',async()=>{
 const {store,writes}=harness();let calls=0;
 // Keep the test process alive while the unref-ed native timeout fires.
 const keepAlive=setInterval(()=>{},1_000);
 try{
  await assert.rejects(runCheck({...config,timeout:100},store,async(_url,{signal})=>{
   calls++;return new Response(new ReadableStream({start(controller){signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});}}));
  }),{code:'timeout'});
 }finally{clearInterval(keepAlive);}
 assert.equal(calls,1);assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
});

test('budget exhaustion, pending work, cache hits and permission denial never dispatch inference',async()=>{
 let calls=0;const noNetwork=async()=>{calls++;return reply();};
 for(const outcome of ['budget','busy'])await assert.rejects(runCheck(config,harness(outcome).store,noNetwork),{code:outcome});
 assert.deepEqual(await runCheck(config,harness('cached').store,noNetwork),{category:'food',cached:true});
 const {store,writes}=harness();let checks=0;
 store.category=async()=>{if(++checks===1)return 'food';throw {code:'42501',message:'private details'};};
 await assert.rejects(runCheck(config,store,noNetwork),{message:'Wakaply AI: permission'});
 assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
 store.category=async()=>null;store.reserve=async()=>assert.fail('Permission must be checked before reservation');
 await assert.rejects(runCheck(config,store,noNetwork),{code:'permission'});
 assert.equal(calls,0);
});

test('diagnostics separate response decoding and size failures without releasing the hold',async()=>{
 for(const [outcome,response] of [
  ['response_decoding_failure',new Response('{"secret":"truncated')],
  ['response_decoding_failure',new Response(new Uint8Array([0xff]))],
  ['response_decoding_failure',new Response(null)],
  ['response_size_exceeded',new Response('x'.repeat(64*1024+1))],
 ]){
  const {store,writes}=harness();const events=[];
  await assert.rejects(runCheck(config,store,async()=>response,event=>events.push(event)),{code:'output'});
  assert.deepEqual(events,[{outcome,usage:'unavailable'}]);
  assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
 }
});

test('choice, finish, content and validation failures are distinct and still settle available usage',async()=>{
 const choice=(content,finish_reason='stop')=>[{finish_reason,message:{content,reasoning_content:'never print me'}}];
 const metered={prompt_tokens:65,completion_tokens:32,total_tokens:97};
 for(const [choices,outcome,finishReason] of [
  [[], 'unexpected_choices',undefined],
  [[...choice('{}'),...choice('{}')], 'unexpected_choices',undefined],
  [[{finish_reason:'stop',message:null}], 'unexpected_choices','stop'],
  [choice('partial','length'), 'non_stop_finish','length'],
  [choice('{"category":"food"}','length'), 'non_stop_finish','length'],
  [choice(undefined,'length'), 'non_stop_finish','length'],
  [choice('','content_filter'), 'non_stop_finish','content_filter'],
  [choice('','provider-private-string'), 'non_stop_finish','unknown'],
  [choice('',null), 'non_stop_finish','missing'],
  [choice(undefined), 'missing_content','stop'],
  [choice(null), 'missing_content','stop'],
  [choice(' \n '), 'empty_content','stop'],
  [choice('{"category":'), 'invalid_json','stop'],
  [choice('{"category":"food","private":"never print me"}'), 'schema_validation_failure','stop'],
  [choice('{"category":"home"}'), 'category_mismatch','stop'],
 ]){
  const {store,writes}=harness();const events=[];let calls=0;
  await assert.rejects(runCheck(config,store,async()=>{calls++;return Response.json({usage:metered,choices});},event=>{
   assert.deepEqual(writes,[['mock-ticket',metered,false]]);events.push(event);
  }),{code:'output'});
  assert.equal(calls,1);
  assert.deepEqual(events,[{outcome,...(finishReason===undefined?{}:{finishReason}),usage:'valid',inputTokens:65,outputTokens:32}]);
  assert.doesNotMatch(formatDiagnostic(events[0]),/never print me|provider-private-string/);
 }
});

test('partial token counts are diagnostic only and diagnostic output takes only allowlisted fields',async()=>{
 const {store,writes}=harness();const events=[];
 await assert.rejects(runCheck(config,store,async()=>reply(undefined,{prompt_tokens:45,completion_tokens:'secret'}),event=>events.push(event)),{code:'usage'});
 assert.deepEqual(writes,[['mock-ticket',undefined,false]]);
 assert.match(formatDiagnostic({...events[0],raw:'secret',authorization:'credential'}),/"inputTokens":45/);
 assert.doesNotMatch(formatDiagnostic({...events[0],raw:'secret',authorization:'credential'}),/secret|raw|credential|authorization/);
 assert.equal(formatDiagnostic({...events[0],finishReason:'secret'}),'Wakaply AI diagnostic: unavailable');
});

test('diagnostics require an explicit development live command and cannot interfere with settlement',async()=>{
 for(const mode of ['production','test',undefined])assert.equal(diagnosticMode(['--live','--diagnostics'],mode),null);
 assert.equal(diagnosticMode(['--diagnostics'],'development'),null);
 assert.deepEqual(diagnosticMode([],undefined),{live:false,diagnostics:false});
 assert.deepEqual(diagnosticMode(['--live','--diagnostics'],'development'),{live:true,diagnostics:true});
 const {store,writes}=harness();
 assert.deepEqual(await runCheck(config,store,async()=>reply(),()=>{throw Error('sink error');}),{category:'food',cached:false});
 assert.deepEqual(writes,[['mock-ticket',usage,true]]);
});
