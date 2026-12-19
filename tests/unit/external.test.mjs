import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTedNotice,tedConnector} from '../../src/external/ted.ts';
import {syncSource} from '../../src/external/sync.ts';
import {tedXml,tedMock,ids} from '../fixtures/ted.mjs';

const day='2026-12-18';
function memory(){
 const rows=new Map(),log=[];
 return {rows,log,begin:async()=> 'run',save:async(_,row)=>{
  if(rows.has(row.publication))return false;
  rows.set(row.publication,row);return true;
 },finish:async(...args)=>log.push(args.slice(1))};
}
test('allowlisted eForms lot metadata excludes buyer location, identities and raw text',()=>{
 const request=parseTedNotice(tedXml(),'123456-2026');
 assert.equal(request.procedure,ids.procedure);
 assert.deepEqual(request.lots.map(({outcome,cpv,country,estimate,currency})=>({outcome,cpv,country,estimate,currency})),[
  {outcome:'request',cpv:'42513000',country:'FRA',estimate:'10000.005',currency:'EUR'},
  {outcome:'request',cpv:null,country:null,estimate:'111111',currency:'JPY'}]);
 assert.equal(request.lots[0].deadline,'2026-12-26');
 assert.doesNotMatch(JSON.stringify(request),/BEL|fixture\.invalid|Private Street|\+32/);
});
test('closed non-award, winners, pending outcomes and corrections stay distinct',()=>{
 const result=tedXml({kind:'result'});
 assert.deepEqual(parseTedNotice(result,'123456-2026').lots.map(a=>[a.lot,a.outcome,a.reason]),
  [['LOT-0001','no_submissions','no-rece'],['LOT-0002','awarded',null]]);
 assert.equal(parseTedNotice(result.replace('no-rece','all-rej'),'123456-2026').lots[0].outcome,'unsuccessful');
 assert.equal(parseTedNotice(result.replace('clos-nw','open-nw'),'123456-2026').lots[0].outcome,'pending');
 const withheld=result.replace('</efac:DecisionReason>','<efac:FieldsPrivacy><efbc:FieldIdentifierCode>no-awa-rea</efbc:FieldIdentifierCode></efac:FieldsPrivacy></efac:DecisionReason>');
 assert.equal(parseTedNotice(withheld,'123456-2026').lots[0].reason,null);
 assert.equal(parseTedNotice(result.replace('<efac:Publication>','<efac:NoticeInformationNondisclosure/><efac:Publication>'),'123456-2026'),null);
 const updates={version:'02',replaces:`${ids.request}-01`,publication:'123458-2026'};
 assert.equal(parseTedNotice(tedXml(updates),updates.publication).lots[0].outcome,'cancelled');
 assert.equal(parseTedNotice(tedXml({...updates,reason:'cancel-intent'}),updates.publication).lots[0].outcome,'pending');
 assert.equal(parseTedNotice(tedXml({...updates,reason:'cor-buy'}),updates.publication).lots[0].outcome,'request');
 assert.equal(parseTedNotice(result.replace('can-standard','can-tran'), '123456-2026'),null);
 assert.equal(parseTedNotice(result.replace('RES-0002','RES-0001').replaceAll('LOT-0002','LOT-0001'),'123456-2026'),null);
 // eForms NoticeTypeCode listName may be absent or differ; the type code and root still identify the form.
 const noListName=tedXml({kind:'result'}).replace('listName="result"','');
 assert.equal(parseTedNotice(noListName,'123456-2026').kind,'result');
 // Deadline is in TenderingTerms in the eForms schema; keep the fallback too.
 const termsDeadline=tedXml().replaceAll('<cac:TenderingProcess>','<cac:TenderingTerms>').replaceAll('</cac:TenderingProcess>','</cac:TenderingTerms>');
 assert.equal(parseTedNotice(termsDeadline,'123456-2026').lots[0].deadline,'2026-12-26');
 // A single-lot result without a TenderLot element is valid only when there are no project lots.
 const single=tedXml({kind:'result'}).replaceAll(/<cac:ProcurementProjectLot>[\s\S]*?<\/cac:ProcurementProjectLot>/g,'')
  .replace(/<efac:NoticeResult>[\s\S]*?<\/efac:NoticeResult>/,'<efac:NoticeResult><efac:LotResult><cbc:TenderResultCode listName="winner-selection-status">clos-nw</cbc:TenderResultCode><efac:DecisionReason><efbc:DecisionReasonCode listName="non-award-justification">no-rece</efbc:DecisionReasonCode></efac:DecisionReason></efac:LotResult></efac:NoticeResult>');
 assert.deepEqual(parseTedNotice(single,'123456-2026').lots.map(a=>[a.lot,a.outcome,a.reason]),[[null,'no_submissions','no-rece']]);
});
test('bounded mocked searches are opt-in, idempotent and never fetch links from responses',async()=>{
 const calls=[],store=memory(),mock=tedMock();
 const connector=tedConnector((url,init)=>{calls.push([url,init]);return mock(url,init);});
 assert.equal(await syncSource(connector,day,store),'disabled');assert.equal(calls.length,0);
 const on={...connector,enabled:()=>true};
 assert.equal(await syncSource(on,day,store),'completed');
 assert.equal(await syncSource(on,day,store),'completed');
 assert.equal(store.rows.size,2);
 assert.deepEqual(store.log,[['completed',1,0,0],['completed',3,0,0]]);
 assert.equal(calls[0][0],'https://api.ted.europa.eu/v3/notices/search');
 assert.equal(calls[0][1].redirect,'error');
 assert.deepEqual(JSON.parse(calls[0][1].body).fields,
  ['publication-number','publication-date','form-type','classification-cpv','place-of-performance-country-lot','non-award-justification']);
 assert.match(JSON.parse(calls[0][1].body).query,/non-award-justification=no-rece.*publication-date=20261218/);
 assert.ok(calls.every(([url])=>url===calls[0][0]));
 const [result,competition]=store.rows.values();
 assert.equal(result.published,day);
 assert.equal(result.identifier,null);
 assert.deepEqual(result.lots,[{lot:null,outcome:'unclear',reason:'no-rece',cpv:'42513000',country:'FRA',region:null,deadline:null,estimate:null,currency:null}]);
 assert.deepEqual(competition.lots,[{lot:null,outcome:'request',reason:null,cpv:null,country:null,region:null,deadline:null,estimate:null,currency:null}]);
 assert.doesNotMatch(JSON.stringify([...store.rows]),/fixture\.invalid/);
});
test('missing required search fields exclude rows; missing optional fields are not guessed',async()=>{
 const store=memory();
 const connector={...tedConnector(async()=>Response.json({totalNoticeCount:2,notices:[
  {'publication-number':'123459-2026','form-type':'result'},
  {'publication-number':'123460-2026','publication-date':[day,`${day}+01:00`],'form-type':'result'}
 ]})),enabled:()=>true};
 assert.equal(await syncSource(connector,day,store),'completed');
 assert.deepEqual(store.log.at(-1),['completed',4,1,0]);
 assert.equal(store.rows.get('123460-2026').lots[0].reason,null);
});
test('malformed envelopes and XML fail safely, 429 settles cooldown, and there are zero retries',async()=>{
 const store=memory();
 for(const [expected,fn,wait] of [
  ['malformed',async()=>Response.json({notices:[42],totalNoticeCount:1}),0],
  ['rate_limited',async()=>new Response('',{status:429,headers:{'retry-after':'90'}}),90],
  ['timeout',async()=>Response.json({notices:[],totalNoticeCount:0,timedOut:true}),0]
 ]){
  let calls=0;
  const connector={...tedConnector(async()=>{calls++;return fn();}),enabled:()=>true};
  assert.equal(await syncSource(connector,day,store),expected);assert.equal(calls,1);
  assert.deepEqual(store.log.at(-1),[expected,0,0,wait]);
 }
 assert.throws(()=>parseTedNotice('<!DOCTYPE doc><doc/>','123456-2026'),{message:'malformed'});
 assert.throws(()=>parseTedNotice(tedXml(),'123457-2026'),{message:'malformed'});
 const connector={...tedConnector(async(_,init)=>new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}))),enabled:()=>true};
 const stop=new AbortController(),pending=syncSource(connector,day,store,stop.signal);
 await new Promise(resolve=>setImmediate(resolve));stop.abort();
 assert.equal(await pending,'timeout');
});
