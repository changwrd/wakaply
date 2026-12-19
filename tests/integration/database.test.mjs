import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import postgres from 'postgres';
import {saveDemandSignal,writeMissedSale} from '../../src/phase2/demand-writes.ts';
import {importKey} from '../../src/phase2/rules.ts';
import {executeClusterPlan} from '../../src/evidence/cluster-engine.ts';
import {parseTedNotice} from '../../src/external/ted.ts';
import {tedXml,ids as tedIds} from '../fixtures/ted.mjs';

if(!process.env.WAKAPLY_TEST_MIGRATION_URL||!process.env.WAKAPLY_TEST_DATABASE_URL){
 try{process.loadEnvFile('.env.local');}catch(e){if(e.code!=='ENOENT')throw Error('Cannot read the dedicated test database configuration.');}
}
const migration=process.env.WAKAPLY_TEST_MIGRATION_URL;
const runtime=process.env.WAKAPLY_TEST_DATABASE_URL;
const dedicated=(raw,username)=>{
 if(!raw)return false;
 try{const u=new URL(raw);return ['postgres:','postgresql:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.pathname==='/wakaply_test'&&!u.search&&!u.hash&&u.username===username;}
 catch{return false;}
};
const uniqueWords=()=>randomUUID().replace(/[0-9-]/g,'x');
const sha=s=>createHash('sha256').update(s).digest('hex');
const mail=id=>`${id}@integration.invalid`;
const privateInput=(changes={})=>({key:randomUUID(),description:'A nearby cold store for evening inventory',category:'food',kind:'service',country:'NG',location:'Lagos',quantity:'2',budget:'1200',currency:'NGN',budgetUnit:'unit',urgency:'soon',language:'en',visibility:'private',organization:'',processing:false,sharing:false,...changes});
const pub=changes=>privateInput({visibility:'public',processing:true,sharing:true,...changes});
const missed=(changes={})=>({...privateInput({description:'Reusable cooler case'}),reason:'Not stocked',date:'2026-12-16',anonymized:false,...changes});
const undo=Error('rollback integration transaction');

test('real PostgreSQL tenant, moderation, and audit boundaries',async t=>{
 assert.ok(dedicated(migration,'wakaply_migrator')&&dedicated(runtime,'wakaply_runtime'),'Set both role URLs for a local wakaply_test database; this suite cannot run without them.');
 const admin=postgres(migration,{max:1,prepare:false});const app=postgres(runtime,{max:1,prepare:false});
 try{
  const [actual]=await app`select current_database() as db,current_user as role,rolsuper,rolbypassrls from pg_roles where rolname=current_user`;
  assert.deepEqual(actual,{db:'wakaply_test',role:'wakaply_runtime',rolsuper:false,rolbypassrls:false});
  const [owner]=await admin`select current_database() as db,current_user as role`;
  assert.deepEqual(owner,{db:'wakaply_test',role:'wakaply_migrator'});

  // Every subtest owns its fixtures and rolls back independently, including unexpected SQL failures.
  const isolated=(name,scenario)=>t.test(name,async()=>{
   await admin.begin(async tx=>{
    const alice=randomUUID(),bob=randomUUID(),clare=randomUUID(),mod=randomUUID();
    for(const user of [alice,bob,clare,mod])await tx`insert into wakaply.profiles(id,email) values(${user},${mail(user)})`;
    await tx`update wakaply.profiles set platform_admin=true where id=${mod}`;
    await tx`set local role wakaply_runtime`;
    const as=async(id='',aal='aal1')=>tx`select set_config('wakaply.actor',${id},true),set_config('wakaply.aal',${aal},true)`;
    const denied=(callback,expected='42501')=>assert.rejects(tx.savepoint(callback),{code:expected});
    const query=(statement,...args)=>tx.unsafe(statement,args);
    const submit=async(body,edit=null,importing=false)=>(await saveDemandSignal(query,body,edit,importing))[0].id;
    const sale=async(org,body,id=null,importing=false)=>(await writeMissedSale(query,org,id,body,importing))[0].id;
    const createOrg=async()=> (await tx`select wakaply.write_org(null,'Wakaply integration workshop','') as id`)[0].id;
    const invite=async(org,user,role)=>{
     const token=sha(randomUUID());await tx`select wakaply.create_invitation(${org},${mail(user)},${role},${token})`;return token;
    };
    await scenario({tx,as,denied,submit,sale,createOrg,invite,alice,bob,clare,mod});
    throw undo;
   }).catch(error=>{if(error!==undo)throw error;});
  });

  await isolated('external procurement is revision-aware, idempotent, MFA-only and not public',async({tx,as,alice,mod,denied})=>{
   const day=new Date().toISOString().slice(0,10);
   await as();
   await denied(s=>s`select wakaply.external_inspect('ted')`);
   await denied(s=>s`select * from wakaply.external_lots`);
   await as(mod,'aal1');
   await denied(s=>s`select wakaply.external_begin('ted',${day}::date)`);
   await as(alice,'aal2');
   await denied(s=>s`select wakaply.external_inspect('ted')`);
   await as(mod,'aal2');
   await denied(s=>s`select * from wakaply.external_notices`);
   const [{run}]=await tx`select wakaply.external_begin('ted',${day}::date) as run`;
   assert.ok(run);
   assert.equal((await tx`select wakaply.external_begin('ted',${day}::date) as run`)[0].run,null);
   const save=async (publication,config)=> (await tx`select wakaply.external_import(${run},${tx.json(parseTedNotice(tedXml({day,publication,...config}),publication))}) as added`)[0].added;
   // Import the amendment before its original, as search results may arrive out of order.
   assert.equal(await save('123458-2026',{version:'02',replaces:`${tedIds.request}-01`}),true);
   assert.equal(await save('123456-2026'),true);
   assert.equal(await save('123457-2026',{kind:'result'}),true);
   assert.equal(await save('123457-2026',{kind:'result'}),false);
   const coarse={publication:'123459-2026',identifier:null,version:null,procedure:null,language:null,published:day,kind:'result',replaces:null,
    lots:[{lot:null,outcome:'unclear',reason:'no-rece',cpv:'42513000',country:'FRA',region:null,deadline:null,estimate:null,currency:null}]};
   const saveSearch=async (row,sql=tx)=>(await sql`select wakaply.external_import(${run},${sql.json(row)}) as added`)[0].added;
   assert.equal(await saveSearch(coarse),true);
   assert.equal(await saveSearch(coarse),false);
   assert.equal(await saveSearch({...coarse,publication:'123457-2026'}),false); // never overwrite a detailed result
   await denied(sql=>saveSearch({...coarse,lots:[{...coarse.lots[0],outcome:'no_submissions'}]},sql),'22023');
   await tx`select wakaply.external_finish(${run},'completed',1,0,0)`;
   const [{data}]=await tx`select wakaply.external_inspect('ted') as data`;
   assert.ok(data.lastSuccess);
   assert.equal(data.runs[0].imported,4);
   assert.equal(data.runs[0].duplicates,1);
   const original=data.signals.find(a=>a.publication==='123456-2026'&&a.lot==='LOT-0001');
   assert.equal(original.superseded,true);
   assert.equal(original.estimate,'10000.005');
   assert.equal(original.related,'123457-2026');
   assert.equal(data.signals.find(a=>a.outcome==='cancelled').replaces,`${tedIds.request}-01`);
   assert.equal(data.signals.find(a=>a.outcome==='no_submissions').reason,'no-rece');
   const search=data.signals.find(a=>a.publication===coarse.publication);
   assert.deepEqual([search.lot,search.outcome,search.related,search.estimate,search.language],['','unclear',null,null,null]);
   await as();
   assert.doesNotMatch(JSON.stringify(await tx`select wakaply.evidence_public()`),/12345[6789]-2026|no_submissions/);
   await denied(s=>s`select wakaply.external_inspect('ted')`);
  });

  await isolated('external AI interpretations use shared budget, cache, MFA and review controls',async({tx,as,alice,mod,denied})=>{
   const day=new Date().toISOString().slice(0,10);
   await as(mod,'aal2');
   const [{run}]=await tx`select wakaply.external_begin('ted',${day}::date) as run`;
   const save=async (publication,config)=>(await tx`select wakaply.external_import(${run},${tx.json(parseTedNotice(tedXml({day,publication,...config}),publication))}) as added`)[0].added;
   assert.equal(await save('123457-2026',{kind:'result'}),true);
   const coarse={publication:'123459-2026',identifier:null,version:null,procedure:null,language:null,published:day,kind:'result',replaces:null,
    lots:[{lot:null,outcome:'unclear',reason:'no-rece',cpv:'42513000',country:'FRA',region:null,deadline:null,estimate:null,currency:null}]};
   assert.equal((await tx`select wakaply.external_import(${run},${tx.json(coarse)}) as added`)[0].added,true);
   await tx`select wakaply.external_finish(${run},'completed',0,0,0)`;
   const [{data:snapshot}]=await tx`select wakaply.external_interpret_data('ted','123457-2026','LOT-0001') as data`;
   assert.equal(snapshot.observation.outcome,'no_submissions');
   assert.equal(snapshot.observation.reason,'no-rece');
   assert.ok(snapshot.candidates.some(c=>c.publication==='123459-2026'));
   const model='accounts/fireworks/models/deepseek-v4p1-flash-1214';
   const book=async fingerprint=> (await tx`select * from wakaply.external_interpret_book('ted','123457-2026','LOT-0001','external-demand-deepseek-v1',${fingerprint},${tx.json(snapshot)},
    ${model},256,32,0.15,0.6,0.25)`)[0];
   await as(mod,'aal1');await denied(s=>s`select * from wakaply.external_interpret_book('ted','123457-2026','LOT-0001','external-demand-deepseek-v1',${'a'.repeat(64)},${tx.json(snapshot)},${model},256,32,0.15,0.6,0.25)`);
   await as(alice,'aal2');await denied(s=>s`select wakaply.external_interpret_data('ted','123457-2026','LOT-0001')`);
   await as(mod,'aal2');
   const reserved=await book('a'.repeat(64));
   assert.equal(reserved.outcome,'reserved');assert.ok(reserved.ticket);
   assert.equal((await book('a'.repeat(64))).outcome,'busy');
   const [{data:prepared}]=await tx`select wakaply.external_interpret_prepare(${reserved.ticket}) as data`;
   assert.deepEqual(prepared,snapshot);
   const result={theme:'goods',outcomeClass:'reported_no_submissions',relationship:'standalone',relatedIndices:[],limitations:['budget_not_available'],abstained:false};
   assert.equal((await tx`select wakaply.external_interpret_settle(${reserved.ticket},120,20,true,${tx.json(result)}) as ok`)[0].ok,true);
   assert.equal((await book('a'.repeat(64))).outcome,'cached');
   await tx`select wakaply.external_interpret_review(${reserved.ticket},'accepted')`;
   const [{data:inspected}]=await tx`select wakaply.external_inspect('ted') as data`;
   const interpretation=inspected.interpretations.find(i=>i.id===reserved.ticket);
   assert.equal(interpretation.review,'accepted');
   assert.equal(interpretation.result.theme,'goods');
   assert.ok(Number(interpretation.estimatedUsd)>0);
   await tx`select wakaply.external_interpret_review(${reserved.ticket},'reopen')`;
   await tx`reset role`;await tx`update wakaply.ai_budget set committed_usd=0.25 where singleton`;await tx`set local role wakaply_runtime`;
   await as(mod,'aal2');
   assert.equal((await book('b'.repeat(64))).outcome,'budget');
   await as();
   assert.doesNotMatch(JSON.stringify(await tx`select wakaply.evidence_public()`),/123457-2026|no_submissions/);
  });

  await isolated('public evidence freezes thresholded consented cohorts and withholds them on invalidation',async({tx,as,alice,bob,clare,mod,denied,submit,createOrg,sale})=>{
   const contributors=[alice,bob,clare,randomUUID(),randomUUID()];
   await tx`reset role`;
   for(const id of contributors.slice(3))await tx`insert into wakaply.profiles(id,email) values(${id},${mail(id)})`;
   await tx`set local role wakaply_runtime`;
   const epoch='2024-10-01';
   const publish=async s=>await s`select wakaply.evidence_publish('food-storage','NG',${epoch}::date)`;
   const submitEvidence=async(signal,s=tx)=>(await s`select wakaply.evidence_submit(${signal},'food-storage',true) as id`)[0].id;
   const get=async()=> (await tx`select wakaply.evidence_admin('all') as data`)[0].data;
   const feed=async()=> (await tx`select wakaply.evidence_public() as data`).map(r=>r.data);
   const source=async(id,idx,changes={})=>{
    await as(id); const signal=await submit(privateInput({kind:'product',processing:true,budget:String(410+idx*35),...changes}));
    await tx`reset role`; await tx`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${signal}`;
    await tx`set local role wakaply_runtime`;return signal;
   };
   const a=await source(alice,0,{processing:false});
   await denied(s=>s`select wakaply.evidence_submit(${a},'food-storage',true)`);
   const pii=await source(alice,0,{location:'25 Main Street'});
   await denied(s=>s`select wakaply.evidence_submit(${pii},'food-storage',true)`);
   const legacy=await source(alice,0,{visibility:'public',sharing:true});
   await denied(s=>s`select wakaply.evidence_submit(${legacy},'food-storage',true)`);
   const org=await createOrg();await sale(org,missed({anonymized:true}));
   const [{id:merchant}]=await tx`select d.id from wakaply.demand_signals d join wakaply.missed_sales m on m.signal_id=d.id where m.organization_id=${org}`;
   await denied(s=>s`select wakaply.evidence_submit(${merchant},'food-storage',true)`);
   const ids=[];
   for(let i=0;i<contributors.length;i++){
    const signal=await source(contributors[i],i);
    await denied(s=>s`select wakaply.evidence_submit(${signal},'food-storage',false)`);
    const id=await submitEvidence(signal);assert.equal(await submitEvidence(signal),id);
    ids.push({signal,id,owner:contributors[i]});
    await denied(s=>s`select * from wakaply.evidence_contributions`);
   }
   const duplicate=await source(alice,0);const duplicateId=await submitEvidence(duplicate);
   await as(bob);await denied(s=>s`select wakaply.evidence_owner(${ids[0].signal})`);
   await as(mod);await denied(s=>s`select wakaply.evidence_admin('all')`);
   await as(mod,'aal2');
   const queue=(await get()).queue;
   const cid=id=>queue.find(x=>x.revision===id).caseId;
   assert.ok(queue.every(entry=>!Object.hasOwn(entry,'description')&&!Object.hasOwn(entry,'contributor_id')));
   for(const id of [ids[0].id,duplicateId,...ids.slice(1,4).map(x=>x.id)])await tx`select wakaply.evidence_review(${cid(id)},'approved','verified')`;
   assert.equal((await get()).groups[0].contributors,4);
   await denied(publish); // disabled by default
   await tx`reset role`;await tx`update wakaply.evidence_policy set enabled=true`;await tx`set local role wakaply_runtime`;
   await denied(publish); // four contributors even with two approvals from Alice
   await tx`select wakaply.evidence_review(${cid(ids[4].id)},'approved','verified')`;
   assert.match((await get()).groups[0].statistics.budgets[0].median,/^480(?:\.0+)?$/);
   await as(alice);await denied(publish);await as(mod,'aal2');await publish(tx);
   await as();const [published]=await feed();
   assert.deepEqual(Object.keys(published).sort(),['budget','calculation','country','coverage','id','limitation','reviewedOn','source','topic','windowEnd','windowStart'].sort());
   assert.equal(published.coverage,'5-9');assert.deepEqual(published.budget,{currency:'NGN',basis:'unit',bandLow:400,bandHigh:500});
   assert.ok(!JSON.stringify(published).includes(ids[0].signal));
   const reverted=Error('rollback invalidation probe');
   async function checkInvalidation(change){
    await tx.savepoint(async sp=>{await change(sp);assert.deepEqual(await feed(),[]);throw reverted;}).catch(err=>{if(err!==reverted)throw err;});
    assert.equal((await feed()).length,1);
   }
   await checkInvalidation(async s=>{await as(alice);await s`select wakaply.transition_signal(${ids[0].signal},'fulfilled')`;});
   await checkInvalidation(async s=>{await as(alice);await saveDemandSignal((statement,...args)=>s.unsafe(statement,args),
    privateInput({kind:'product',processing:true,description:'Edited safe storage request'}),ids[0].signal,false);});
   await checkInvalidation(async s=>{await as(mod,'aal2');await s`select wakaply.evidence_review(${cid(ids[0].id)},'suspended','policy')`;});
   await checkInvalidation(async s=>{await as(mod,'aal2');await s`select wakaply.evidence_restrict(${cid(ids[0].id)},true)`;});
   await checkInvalidation(async s=>{await s`reset role`;await s`update wakaply.evidence_contributions set expires_at=clock_timestamp()-interval '1 day' where id=${ids[0].id}`;await s`set local role wakaply_runtime`;});
   await as(alice);await tx`select wakaply.evidence_withdraw(${ids[0].signal})`;
   await as();assert.deepEqual(await feed(),[]);
   await as(mod,'aal2');await denied(publish); // the sealed slice can never be reissued
   await denied(s=>s`update wakaply.audit_logs set meta='{}'`,'42501');
  });

  await isolated('public evidence acceptance, privacy, currencies, and concurrency safeguards',async({tx,as,alice,bob,clare,mod,denied,submit,createOrg,sale})=>{
   const contributors=[alice,bob,clare,randomUUID(),randomUUID()];
   await tx`reset role`;
   for(const id of contributors.slice(3))await tx`insert into wakaply.profiles(id,email) values(${id},${mail(id)})`;
   await tx`set local role wakaply_runtime`;
   const epoch='2024-10-01',topic='food-storage';
   const publish=async s=>await s`select wakaply.evidence_publish(${topic},'NG',${epoch}::date)`;
   const feed=async()=> (await tx`select wakaply.evidence_public() as data`).map(r=>r.data);
   const overview=async()=> (await tx`select wakaply.evidence_admin('all') as data`)[0].data;
   const source=async(user,changes={})=>{
    await as(user);
    const signal=await submit(privateInput({kind:'product',processing:true,...changes}));
    await tx`reset role`;
    await tx`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${signal}`;
    await tx`set local role wakaply_runtime`;
    return signal;
   };
   const contribute=async(user,signal,optIn=true)=>{
    await as(user);
    const id=(await tx`select wakaply.evidence_submit(${signal},${topic},${optIn}) as id`)[0].id;
    return id;
   };
   const approve=async id=>{
    await as(mod,'aal2');
    const data=await overview();
    const entry=data.queue.find(item=>item.revision===id);
    await tx`select wakaply.evidence_review(${entry.caseId},'approved','verified')`;
   };

   // Four independent contributors remain private until every consent boundary is satisfied.
   const initial=[
    await source(contributors[0],{language:'en',budget:'410.5050'}),
    await source(contributors[1],{language:'fr',budget:'480.7525'}),
    await source(contributors[2],{language:'ar',budget:'520.2575'}),
    await source(contributors[3],{language:'he',budget:'600.0000'})
   ];
   for(let index=0;index<initial.length;index++){
    await as(contributors[index]);
    const [row]=await tx`select visibility,status,source_id,sharing_consent from wakaply.demand_signals where id=${initial[index]}`;
    assert.equal(row.visibility,'private');assert.equal(row.status,'draft');assert.equal(row.sharing_consent,false);
    await denied(s=>s`select wakaply.evidence_submit(${initial[index]},${topic},false)`);
   }
   const ids=[];for(let i=0;i<initial.length;i++){
    const id=await contribute(contributors[i],initial[i]);
    assert.equal(await contribute(contributors[i],initial[i]),id);ids.push(id);
   }
   await as(contributors[1]);await denied(s=>s`select wakaply.evidence_owner(${initial[0]})`);
   await as(mod);await denied(s=>s`select wakaply.evidence_admin('all')`);
   await as(mod,'aal2');const firstView=await overview();
   assert.equal(firstView.queue.length,4);
   for(const id of ids)await approve(id);
   const approvedView=await overview();
   assert.equal(approvedView.groups[0].contributors,4);assert.equal(approvedView.groups[0].ready,false);

   // A second submission from one contributor cannot inflate distinct contributor support.
   const repeated=await source(contributors[0],{language:'en',budget:'430.0000'});
   const repeatedId=await contribute(contributors[0],repeated);await approve(repeatedId);
   assert.equal((await overview()).groups[0].contributors,4);assert.equal((await overview()).groups[0].ready,false);

   // The fifth independent contributor reaches the threshold, but publication still requires authorization.
   const fifth=await source(contributors[4],{language:'zh',currency:'USD',budget:'100.0000'});
   const fifthId=await contribute(contributors[4],fifth);await approve(fifthId);
   const ready=await overview();
   assert.equal(ready.groups[0].contributors,5);assert.equal(ready.groups[0].ready,true);
   const ngn=ready.groups[0].statistics.budgets.find(row=>row.currency==='NGN');
   const usd=ready.groups[0].statistics.budgets.find(row=>row.currency==='USD');
   assert.equal(ngn.observations,4);assert.equal(ngn.median,'500.5050000000000000');
   assert.equal(usd.observations,1);assert.equal(usd.median,'100.0000000000000000');
   assert.deepEqual(ready.groups[0].statistics.quantities,[{unit:null,observations:5,total:null}]);
   assert.deepEqual(ready.groups[0].statistics.languages,['ar','en','fr','he','zh']);
   await as(contributors[0]);await denied(publish);await as(mod,'aal2');

   // Personal information, unsupported geography, merchant records, and imported records never qualify.
   const contact=await source(contributors[0],{location:'12 Private Street'});
   await denied(s=>s`select wakaply.evidence_submit(${contact},${topic},true)`);
   const foreign=await source(contributors[0],{country:'ZZ'});
   await denied(s=>s`select wakaply.evidence_submit(${foreign},${topic},true)`);
   const org=await createOrg();const merchant=await sale(org,missed({anonymized:true}));
   await denied(s=>s`select wakaply.evidence_submit(${merchant},${topic},true)`);
   await as(contributors[0]);
   const imported=await submit(privateInput({kind:'product',processing:true}),null,true);
   await denied(s=>s`select wakaply.evidence_submit(${imported},${topic},true)`);

   // Publication is serialized and rechecks eligibility under concurrency.
   await tx`select pg_advisory_xact_lock(657404120)`;
   const competitor=postgres(runtime,{max:1,prepare:false});
   try{
    await assert.rejects(competitor.begin(async connection=>{
     await connection`set local lock_timeout='200ms'`;
     await connection`select pg_advisory_xact_lock(657404120)`;
    }),{code:'55P03'});
   }finally{await competitor.end({timeout:2});}

   await tx`reset role`;await tx`update wakaply.evidence_policy set enabled=true`;await tx`set local role wakaply_runtime`;
   await as(mod,'aal2');await publish(tx);
   await as();const [published]=await feed();
   assert.deepEqual(Object.keys(published).sort(),['budget','calculation','country','coverage','id','limitation','reviewedOn','source','topic','windowEnd','windowStart'].sort());
   assert.equal(published.coverage,'5-9');assert.equal(published.budget,null);
   assert.ok(!JSON.stringify(published).includes(initial[0]));assert.ok(!JSON.stringify(published).includes('410.5050'));

   const reverted=Error('rollback material revision');
   await tx.savepoint(async sp=>{
    await as(contributors[0]);
    await saveDemandSignal((statement,...args)=>sp.unsafe(statement,args),privateInput({kind:'product',processing:true,description:'Edited safe storage request'}),initial[0],false);
    await as();assert.deepEqual(await feed(),[]);throw reverted;
   }).catch(error=>{if(error!==reverted)throw error;});
   assert.equal((await feed()).length,1);

   await as(contributors[1]);await tx`select wakaply.evidence_withdraw(${initial[1]})`;
   await as();assert.deepEqual(await feed(),[]);
   await as(mod,'aal2');await denied(publish);
   const finalView=await overview();
   assert.equal(finalView.groups.length,0);
   assert.equal(finalView.published[0].visible,false);
  });
  await isolated('public clustering gates projection, scopes billing and invalidates confirmed evidence',async({tx,as,alice,bob,clare,mod,denied,submit})=>{
   const projection='food-storage', period='2024-10-01';
   const model='accounts/fireworks/models/deepseek-v4p1-flash-1214';
   const seed=async (user,description,language)=>{
    await as(user);
    const id=await submit(privateInput({kind:'product',description,language,processing:true}));
    await tx`reset role`;await tx`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${id}`;
    await tx`set local role wakaply_runtime`;
    const [{rev}]=await tx`select wakaply.evidence_submit(${id},${projection},true) as rev`;
    return {user,id,rev};
   };
   const a=await seed(alice,'Portable refrigerator cabinet','en'),b=await seed(bob,'Armoire frigorifique mobile','fr'),
    c=await seed(clare,'Tragbarer Kühlschrank','de');
   const data=async()=> (await tx`select wakaply.evidence_admin('all') as data`)[0].data;
   const plan=async()=> (await tx`select wakaply.cluster_plan('NG',${period}::date) as data`).map(r=>r.data);
   const read=async()=> (await tx`select wakaply.cluster_review_queue('NG',${period}::date) as data`).map(r=>r.data);
   const grant=async(x)=>{await as(x.user);await tx`select wakaply.cluster_consent(${x.rev},true,'preserve','battery_only')`;};
   await as(alice);await denied(s=>s`select wakaply.cluster_consent(${a.rev},true,'preserve','battery_only')`);
   await denied(s=>s`select wakaply.cluster_plan('NG',${period}::date)`);
   await as(mod);await denied(s=>s`select wakaply.cluster_plan('NG',${period}::date)`);
   await as(mod,'aal2');
   const queue=(await data()).queue;
   for(const x of [a,b,c]){
    const {caseId}=queue.find(row=>row.revision===x.rev);
    await tx`select wakaply.evidence_review(${caseId},'approved','verified')`;
   }
   assert.deepEqual(await plan(),[]);
   await as(bob);await denied(s=>s`select wakaply.cluster_consent(${a.rev},true,'preserve','battery_only')`);
   for(const x of [a,b,c])await grant(x);
   await as(mod,'aal2');assert.deepEqual(await plan(),[]);
   await denied(s=>s`select * from wakaply.evidence_cluster_consent`);
   assert.equal((await tx`select * from wakaply.cluster_projection_queue('NG',${period}::date)`).length,3);
   for(const x of [a,b,c])await tx`select wakaply.cluster_review_projection(${x.rev})`;
   const pairs=await plan();assert.equal(pairs.length,3);assert.ok(pairs.every(p=>!p.exact));
   const [first,second]=pairs;let dispatches=0;
   const cfg={model,pricedModel:model,key:'fixture-only',input:2048,output:128,inputRate:'0.15',outputRate:'0.6',cap:'0.25',timeout:1000};
   const book=async(pair,digest,cap=cfg.cap)=>(await tx`select * from wakaply.cluster_book(${pair.left},${pair.right},'ai',${digest},
     ${cfg.model},${cfg.input},${cfg.output},${cfg.inputRate},${cfg.outputRate},${cap})`)[0];
   const prepare=async id=>(await tx`select wakaply.cluster_prepare(${id}) as data`)[0].data;
   const settle=async(id,usage,value)=>(await tx`select wakaply.cluster_settle(${id},${usage?.prompt_tokens??null},
    ${usage?.completion_tokens??null},${value?.verdict??null},${value?.reason??null}) as data`)[0].data;
   await tx.savepoint(async()=>{assert.equal((await book(first,sha('budget'), '0.000001')).outcome,'budget');throw undo;})
    .catch(error=>{if(error!==undo)throw error;});
   const response=async(_url,request)=>{
    dispatches++;
    const body=JSON.parse(request.body);assert.equal(body.reasoning_effort,'none');
    const external=JSON.parse(body.messages[1].content);
    assert.deepEqual(Object.keys(external[0]).sort(),['category','kind','purpose','requirement','topic']);
    assert.ok(!request.body.includes(a.id)&&!request.body.includes(a.rev)&&!request.body.includes('frigorifique'));
    return Response.json({usage:{prompt_tokens:120,completion_tokens:40,total_tokens:160},choices:[{finish_reason:'stop',message:{
     content:JSON.stringify({verdict:'equivalent',reason:'same_requirements',evidence:'supported',purpose:'same',requirements:'aligned'})
    }}]});
   };
   const run=pair=>executeClusterPlan([pair],cfg,{book,prepare,settle},response);
   assert.equal(await run(first),'completed');
   assert.equal(await run(first),'completed');assert.equal(dispatches,1);
   assert.equal(await run(second),'completed');
   const suggestions=await read();assert.equal(suggestions.length,2);
   assert.ok(suggestions.every(r=>!r.confirmed&&r.model===model&&r.profile==='public-cluster-deepseek-v1'));
   await tx`select wakaply.cluster_review(${suggestions[0].id},true)`;
   await denied(s=>s`select wakaply.cluster_review(${suggestions[1].id},true)`);
   assert.equal((await tx`select * from wakaply.evidence_public()`).length,0);
   const supported=await read();
   const [, , third]=pairs,confirmed=supported.find(x=>x.confirmed);
   const member=[a,b,c].find(x=>[confirmed.left,confirmed.right].includes(x.rev)&&[third.left,third.right].includes(x.rev));
   const inFlight=await book(third,sha('in-flight'));assert.equal(inFlight.outcome,'reserved');
   assert.equal((await prepare(inFlight.ticket)).length,2);assert.equal(await prepare(inFlight.ticket),null);
   await as(member.user);await tx`select wakaply.cluster_consent(${member.rev},false,null,null)`;
   await denied(s=>s`select wakaply.cluster_consent(${member.rev},true,'preserve','battery_only')`);
   await as(mod,'aal2');assert.ok((await read()).every(row=>!row.confirmed));
   assert.equal(await settle(inFlight.ticket,{prompt_tokens:120,completion_tokens:40},{verdict:'equivalent',reason:'same_requirements'}),false);
   const remaining=[a,b,c].find(x=>x.rev!==member.rev);
   for(const change of [
    async()=>{await as(mod,'aal2');await tx`select wakaply.evidence_review(${queue.find(x=>x.revision===remaining.rev).caseId},'suspended','policy')`;},
    async()=>{await as(remaining.user);await submit(privateInput({kind:'product',processing:true,description:'Edited fictional storage cabinet'}),remaining.id);}
   ])await tx.savepoint(async()=>{
    await change();await as(mod,'aal2');assert.deepEqual(await plan(),[]);assert.deepEqual(await read(),[]);throw undo;
   }).catch(error=>{if(error!==undo)throw error;});
   await as(remaining.user);await tx`select wakaply.transition_signal(${remaining.id},'fulfilled')`;
   await as(mod,'aal2');assert.deepEqual(await plan(),[]);
   await tx`reset role`;
   const metered=await tx`select state,estimated_usd::text from wakaply.ai_usage where prompt_version='public-cluster-deepseek-v1'`;
   assert.equal(metered.length,3);assert.equal(metered.filter(r=>r.state==='succeeded').length,2);
   assert.ok(metered.every(r=>r.estimated_usd==='0.000042000000'));
  });
  await isolated('normalized public exact candidates are idempotent, unconfirmed and unmetered',async({tx,as,alice,bob,mod,submit,denied})=>{
   for(const [person,description] of [[alice,'Armoire réfrigérée fictive'],[bob,'Armoire   re\u0301frige\u0301re\u0301e fictive']]){
    await as(person);
    const source=await submit(privateInput({kind:'product',processing:true,description,language:'fr'}));
    const [{rev}]=await tx`select wakaply.evidence_submit(${source},'food-storage',true) as rev`;
    await as(mod,'aal2');
    const [{data}]=await tx`select wakaply.evidence_admin('all') as data`;
    await tx`select wakaply.evidence_review(${data.queue.find(row=>row.revision===rev).caseId},'approved','verified')`;
    await as(person);await tx`select wakaply.cluster_consent(${rev},true,'preserve','unspecified')`;
    await denied(s=>s`select wakaply.cluster_review_projection(${rev})`);
    await as(mod,'aal2');await tx`select wakaply.cluster_review_projection(${rev})`;
   }
   const [{data}]=await tx`select wakaply.cluster_plan('NG',date_trunc('quarter',current_timestamp AT TIME ZONE 'UTC')::date) as data`;
   assert.equal(data.exact,true);
   const book=async(key)=>(await tx`select * from wakaply.cluster_book(${data.left},${data.right},'exact',${sha(key)},null,null,null,null,null,null)`)[0].outcome;
   assert.equal(await book('first'),'recorded');assert.equal(await book('different fingerprint, same exact pair'),'existing');
   const [{data:pair}]=await tx`select wakaply.cluster_review_queue('NG',date_trunc('quarter',current_timestamp AT TIME ZONE 'UTC')::date) as data`;
   assert.equal(pair.method,'exact');assert.equal(pair.confirmed,false);assert.equal(pair.model,null);
   await tx`reset role`;assert.equal((await tx`select * from wakaply.ai_usage`).length,0);
  });
  await isolated('cluster review requires all direct proofs, preserves five contributors and prevents overlapping confirmations',async({tx,as,alice,bob,clare,mod,submit,denied})=>{
   const people=[alice,bob,clare,randomUUID(),randomUUID(),randomUUID()];
   await tx`reset role`;
   for(const person of people.slice(3))await tx`insert into wakaply.profiles(id,email) values(${person},${mail(person)})`;
   await tx`set local role wakaply_runtime`;
   const rows=[];
   for(const [index,person] of people.entries()){
    await as(person);
    const signal=await submit(privateInput({kind:'product',processing:true,description:index===5?'Fictional unrelated wording':'Fictional exact cabinet'}));
    const [{rev}]=await tx`select wakaply.evidence_submit(${signal},'food-storage',true) as rev`;
    await as(mod,'aal2');
    const [{data}]=await tx`select wakaply.evidence_admin('all') as data`;
    await tx`select wakaply.evidence_review(${data.queue.find(x=>x.revision===rev).caseId},'approved','verified')`;
    await as(person);
    const [{data:own}]=await tx`select wakaply.cluster_owner_consent(${signal}) as data`;
    assert.deepEqual(own,{revision:rev,state:'missing'});
    await tx`select wakaply.cluster_consent(${rev},true,'preserve','mains_only')`;
    await as(mod,'aal2');await tx`select wakaply.cluster_review_projection(${rev})`;
    rows.push({rev,signal,person});
   }
   const ids=rows.slice(0,5).map(x=>x.rev);
   const create=(connection,members)=>connection`select wakaply.cluster_group_create(string_to_array(${members.join(',')},',')::uuid[]) as id`;
   const quarter=`date_trunc('quarter',current_timestamp AT TIME ZONE 'UTC')::date`;
   const desk=async()=> (await tx.unsafe(`select wakaply.cluster_workbench('NG',${quarter}) as data`))[0].data;
   await as(alice);await denied(s=>create(s,ids));await denied(s=>s`select wakaply.cluster_workbench('NG',current_date)`);
   await as(mod);await denied(s=>create(s,ids));await as(mod,'aal2');
   await denied(s=>create(s,[...ids.slice(0,4),rows[5].rev]),'22023');
   await denied(s=>create(s,[ids[0],ids[0],ids[1]]));
   const [left,right]=[ids[0],rows[5].rev].sort();
   const [{ticket}]=await tx`select * from wakaply.cluster_book(${left},${right},'ai',${sha('related-fixture')},
    'accounts/fireworks/models/deepseek-v4p1-flash-1214',2048,128,0.15,0.60,0.25)`;
   assert.ok(ticket);
   assert.ok((await tx`select wakaply.cluster_prepare(${ticket}) as data`)[0].data);
   assert.equal((await tx`select wakaply.cluster_settle(${ticket},100,40,'related','alternative_not_interchangeable') as ok`)[0].ok,true);
   await tx`select wakaply.cluster_decide_pair(${ticket},'confirm','pending')`;
   const related=(await desk()).pairs.find(x=>x.id===ticket);
   assert.equal(related.reviewed,true);assert.equal(related.confirmed,false);
   await tx`select wakaply.cluster_decide_pair(${ticket},'reopen','reviewed')`;
   await denied(s=>create(s,[ids[0],ids[1],rows[5].rev]),'22023');
   const [{id}]=await create(tx,ids);
   const [group]=(await desk()).groups;assert.equal(group.id,id);assert.equal(group.state,'pending');assert.equal(group.members.length,5);
   assert.equal((await desk()).threshold,5);
   const first=[...ids].sort().slice(0,2);
   await tx`select * from wakaply.cluster_book(${first[0]},${first[1]},'exact',${sha('review-exact')},null,null,null,null,null,null)`;
   const pair=(await desk()).pairs.find(x=>x.method==='exact');
   await tx`select wakaply.cluster_group_decide(${id},'confirm',0)`;
   await denied(s=>s`select wakaply.cluster_decide_pair(${pair.id},'confirm','pending')`);
   await denied(s=>s`select wakaply.cluster_group_decide(${id},'reopen',0)`);
   assert.equal((await desk()).groups[0].state,'confirmed');
   assert.equal((await tx`select * from wakaply.evidence_public()`).length,0);
   await tx`select wakaply.cluster_group_decide(${id},'reopen',1)`;
   await tx`select wakaply.cluster_decide_pair(${pair.id},'reject','pending')`;
   assert.equal((await desk()).pairs.find(x=>x.id===pair.id).rejected,true);assert.equal((await desk()).groups[0].live,false);
   await tx`select wakaply.cluster_decide_pair(${pair.id},'reopen','rejected')`;
   assert.equal((await desk()).groups[0].live,false);
   const [{id:otherGroup}]=await create(tx,ids.slice(0,4));
   await tx`select wakaply.cluster_group_decide(${otherGroup},'confirm',0)`;
   await as(rows[0].person);await tx`select wakaply.cluster_consent(${rows[0].rev},false,null,null)`;
   await as(mod,'aal2');
   assert.equal((await desk()).groups.find(x=>x.id===otherGroup).live,false);
   assert.ok((await desk()).audit.every(x=>Object.keys(x).sort().join(',')==='at,event'));
  });
  await isolated('confirmed cluster releases share frozen claims with legacy publication and fail closed',async({tx,as,alice,bob,clare,mod,submit,denied})=>{
   const people=[alice,bob,clare,randomUUID(),randomUUID(),randomUUID()];
   await tx`reset role`;
   for(const p of people.slice(3))await tx`insert into wakaply.profiles(id,email) values(${p},${mail(p)})`;
   await tx`set local role wakaply_runtime`;
   const rows=[],epoch='2024-10-01';
   async function seed(person,index){
    await as(person);
    const signal=await submit(privateInput({kind:'product',processing:true,
     description:index===5?'Different fictional insulated carrier':'Fictional battery cabinet',budget:index===5?'':`${480+index*10}.1234`}));
    await tx`reset role`;await tx`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${signal}`;
    await tx`set local role wakaply_runtime`;
    const [{rev}]=await tx`select wakaply.evidence_submit(${signal},'food-storage',true) as rev`;
    await as(mod,'aal2');
    const [{data}]=await tx`select wakaply.evidence_admin('all') as data`;
    const {caseId}=data.queue.find(x=>x.revision===rev);
    await tx`select wakaply.evidence_review(${caseId},'approved','verified')`;
    await as(person);await tx`select wakaply.cluster_consent(${rev},true,'preserve','battery_only')`;
    await as(mod,'aal2');await tx`select wakaply.cluster_review_projection(${rev})`;
    return {person,signal,rev,caseId};
   }
   for(const [index,person] of people.entries())rows.push(await seed(person,index));
   const duplicate=await seed(alice,6);
   const ids=rows.slice(0,5).map(r=>r.rev);
   const group=async(list,s=tx)=>(await s`select wakaply.cluster_group_create(string_to_array(${list.join(',')},',')::uuid[]) as id`)[0].id;
   const publish=(s,id)=>s`select wakaply.cluster_publish(${id},1,'NG',${epoch}::date)`;
   const legacy=s=>s`select wakaply.evidence_publish('food-storage','NG',${epoch}::date)`;
   const ready=async id=>(await tx`select wakaply.cluster_publication_readiness('NG',${epoch}::date) as data`).find(r=>r.data.id===id).data;
   const feed=async()=>(await tx`select wakaply.evidence_public() as data`).map(r=>r.data);
   const rollback=work=>tx.savepoint(async s=>{await work(s);throw undo;}).catch(err=>{if(err!==undo)throw err;});
   const small=await group(ids.slice(0,4));
   await tx`select wakaply.cluster_group_decide(${small},'confirm',0)`;
   assert.equal((await ready(small)).reason,'threshold');await denied(s=>publish(s,small));
   await tx`select wakaply.cluster_group_decide(${small},'reopen',1)`;
   await denied(s=>group([duplicate.rev,...ids.slice(0,4)],s),'22023');
   const [a,b]=[rows[0].rev,rows[5].rev].sort();
   const [{ticket}]=await tx`select * from wakaply.cluster_book(${a},${b},'ai',${sha('separate-related')},
    'accounts/fireworks/models/deepseek-v4p1-flash-1214',2048,128,0.15,0.6,0.25)`;
   await tx`select wakaply.cluster_prepare(${ticket})`;
   await tx`select wakaply.cluster_settle(${ticket},100,40,'related','alternative_not_interchangeable')`;
   await denied(s=>group([...ids,rows[5].rev],s),'22023');
   const id=await group(ids);
   await tx`select wakaply.cluster_group_decide(${id},'confirm',0)`;
   await denied(s=>publish(s,id));
   await tx`reset role`;await tx`update wakaply.evidence_policy set enabled=true`;await tx`set local role wakaply_runtime`;
   assert.equal((await ready(id)).reason,'ready');
   assert.match((await ready(id)).statistics.budgets[0].median,/^500\.12340*$/);
   assert.deepEqual(await feed(),[]);
   await as(alice);await denied(s=>publish(s,id));await denied(s=>s`select wakaply.cluster_publication_readiness('NG',${epoch}::date)`);
   await as(mod);await denied(s=>publish(s,id));await as(mod,'aal2');
   await rollback(async s=>{await legacy(s);assert.equal((await ready(id)).reason,'claimed');await denied(x=>publish(x,id));});
   const [left,right]=[...ids].sort().slice(0,2);
   await tx`select * from wakaply.cluster_book(${left},${right},'exact',${sha('sealed-proof')},null,null,null,null,null,null)`;
   const exact=(await tx`select wakaply.cluster_review_queue('NG',${epoch}::date) as data`).find(r=>r.data.method==='exact').data;
   await publish(tx,id);await denied(legacy);await denied(s=>publish(s,id));
   assert.equal((await ready(id)).reason,'published');
   await as();
   const [finding]=await feed();
   assert.equal(finding.calculation,'confirmed-cluster-country-quarter-v1');assert.equal(finding.coverage,'5-9');
   assert.deepEqual(finding.budget,{currency:'NGN',basis:'unit',bandLow:500,bandHigh:600});
   assert.deepEqual(Object.keys(finding).sort(),['id','topic','country','windowStart','windowEnd','coverage','reviewedOn','source','calculation','limitation','budget'].sort());
   for(const secret of [id,...ids,...rows.map(r=>r.signal),'Fictional battery cabinet'])assert.ok(!JSON.stringify(finding).includes(secret));
   await rollback(async s=>{
    await as(mod,'aal2');await s`select wakaply.cluster_reject_sealed_proof(${id},${exact.id},1)`;
    await as();assert.deepEqual(await feed(),[]);
   });
   await rollback(async s=>{
    await as(mod,'aal2');await s`select wakaply.cluster_reopen_publication(${id},1)`;
    assert.equal((await ready(id)).reason,'withheld');await denied(x=>publish(x,id));
   });
   await rollback(async s=>{
    await as(mod,'aal2');await s`select wakaply.evidence_review(${rows[0].caseId},'suspended','policy')`;
    await as();assert.deepEqual(await feed(),[]);
   });
   await rollback(async()=>{
    await as(alice);await submit(privateInput({kind:'product',processing:true,description:'Modified fictional cabinet'}),rows[0].signal);
    await as();assert.deepEqual(await feed(),[]);
   });
   await rollback(async s=>{
    await as(alice);await s`select wakaply.cluster_consent(${rows[0].rev},false,null,null)`;
    await as();assert.deepEqual(await feed(),[]);
   });
   await as(alice);await tx`select wakaply.evidence_withdraw(${rows[0].signal})`;
   await as();assert.deepEqual(await feed(),[]);
   await as(mod,'aal2');await denied(legacy);
   await tx`reset role`;
   assert.equal((await tx`select count(*)::int as n from wakaply.evidence_finding_members`)[0].n,5);
  });
  await isolated('demand insights protect external consent, analysis and reviews across tenants and revisions',async({tx,as,alice,bob,clare,mod,denied,createOrg,sale,invite})=>{
   await tx`reset role`;await tx`update wakaply.ai_budget set committed_usd=0, halted=false`;await tx`set local role wakaply_runtime`;
   await as(alice);const org=await createOrg();
   const mt=await invite(org,bob,'manager'),vt=await invite(org,clare,'viewer');
   await as(bob);await tx`select wakaply.accept_invitation(${mt})`;
   await as(clare);await tx`select wakaply.accept_invitation(${vt})`;
   await as(alice);
   const [a,b,c]=[await sale(org,missed({anonymized:true})),await sale(org,missed({anonymized:true})),
    await sale(org,missed({anonymized:true,description:'Insulated portable fixture container'}))].sort();
   // Choose the exact pair by inspecting test fixture text, independently of UUID ordering.
   const records=await tx`select m.id,m.insight_revision,d.description from wakaply.missed_sales m join wakaply.demand_signals d on d.id=m.signal_id where m.id in (${a},${b},${c}) order by m.id`;
   const get=async()=> (await tx`select wakaply.insight_overview(${org},'suggested') as data`)[0].data;
   const dashboard=async(pair=null)=>(await tx`select wakaply.insight_dashboard(${org},'overview',null,${pair}::uuid) as data`)[0].data;
   assert.equal((await get()).eligible,0);assert.equal((await get()).noExternal,3);
   await as(mod,'aal2');await denied(s=>s`select wakaply.insight_overview(${org},'suggested')`);
   await as(clare);assert.equal((await get()).eligible,0);
   await denied(s=>s`select wakaply.insight_begin(${org},${randomUUID()})`);
   await denied(s=>s`select * from wakaply.insight_candidates(${org})`);
   await as(bob);await denied(s=>s`select wakaply.insight_consent(${org},${a},${records[0].insight_revision},true,'store','reusable')`);
   await as(alice);
   for(const row of records)await tx`select wakaply.insight_consent(${org},${row.id},${row.insight_revision},true,'store','reusable')`;
   assert.equal((await get()).eligible,3);
   const current=async()=>await tx`select m.id,m.insight_revision,d.description from wakaply.missed_sales m join wakaply.demand_signals d on d.id=m.signal_id where m.id in (${a},${b},${c}) order by m.id`;
   const ready=await current(),[x,y]=ready.filter(row=>row.description==='Reusable cooler case');
   const run=randomUUID();
   assert.equal((await tx`select wakaply.insight_begin(${org},${run}) as state`)[0].state,'started');
   assert.equal((await tx`select * from wakaply.insight_capture(${org},${run})`).length,3);
   await as(bob);assert.equal((await tx`select wakaply.insight_begin(${org},${randomUUID()}) as state`)[0].state,'busy');
   await as(alice);
   const addExact=async()=> (await tx`select wakaply.insight_exact(${org},${run},${x.id},${y.id},${x.insight_revision},${y.insight_revision}) as ok`)[0].ok;
   assert.equal(await addExact(),true);assert.equal(await addExact(),false);
   const [proposal]=(await get()).pairs;assert.equal(proposal.state,'suggested');
   await as(clare);await denied(s=>s`select wakaply.insight_review(${org},${proposal.id},0,'confirmed')`);
   await as(bob);await tx`select wakaply.edit_profile('Fixture manager','en')`;
   await tx`select wakaply.insight_review(${org},${proposal.id},0,'confirmed')`;
   assert.equal((await dashboard()).confirmed,1);
   assert.equal((await dashboard(proposal.id)).target.left.reasonUnavailable,'Not stocked');
   assert.equal((await dashboard(proposal.id)).target.history[0].self,true);
   await as(clare);const viewerView=await dashboard();assert.equal(viewerView.runs[0].by,null);assert.equal(viewerView.runs[0].considered,3);
   assert.equal((await dashboard(proposal.id)).target.history[0].reviewer,'Fixture manager');
   await as(mod,'aal2');await denied(s=>s`select wakaply.insight_dashboard(${org},'overview',null,${proposal.id})`);
   await as(bob);
   await tx`select wakaply.edit_profile('private@example.invalid','en')`;
   await as(clare);
   assert.deepEqual(((await dashboard(proposal.id)).target.history).map(entry=>[entry.reviewer,entry.self]),[[null,false]]);
   await as(bob);
   await denied(s=>s`select wakaply.insight_review(${org},${proposal.id},0,'dismissed')`);
   await tx`select wakaply.insight_review(${org},${proposal.id},1,'dismissed')`;
   const dismissed=(await tx`select wakaply.insight_overview(${org},'dismissed') as data`)[0].data;
   assert.deepEqual(dismissed.pairs[0].history.map(h=>[h.previous,h.decision]),[['confirmed','dismissed'],['suggested','confirmed']]);
   await tx`select wakaply.insight_review(${org},${proposal.id},2,'suggested')`;
   assert.equal((await dashboard()).findings.length,0);
   await as(alice);
   const [p,q]=ready.filter(row=>row.id!==x.id);
   const reuse=async()=> (await tx`select * from wakaply.insight_reserve(${org},${run},${p.id},${q.id},${p.insight_revision},${q.insight_revision},
    'accounts/fireworks/models/deepseek-v4p1-flash-1214',${sha('same-fixture')},128,16,1000,1000,0.25)`)[0];
   const first=await reuse();assert.equal(first.outcome,'reserved');
   await tx`select wakaply.insight_prepare(${org},${run},${first.ticket})`;
   assert.equal((await tx`select wakaply.insight_settle(${org},${run},${first.ticket},20,12,'related','alternative_not_interchangeable') as ok`)[0].ok,true);
   assert.equal((await reuse()).outcome,'existing');
   assert.equal((await get()).pairs.length,2);
   const alternative=(await get()).pairs.find(pair=>pair.method==='ai');
   await tx`select wakaply.insight_review(${org},${alternative.id},0,'related')`;
   await tx`select wakaply.insight_review(${org},${proposal.id},3,'confirmed')`;
   const found=await dashboard();
   assert.equal(found.confirmed,1);assert.equal(found.related,1);
   assert.deepEqual(found.findings[0].alternatives.map(entry=>entry.pairId),[alternative.id]);
   const [l,r]=ready.filter(row=>row.id!==y.id);
   const reserve=async(cap=0.25)=>(await tx`select * from wakaply.insight_reserve(${org},${run},${l.id},${r.id},${l.insight_revision},${r.insight_revision},
    'accounts/fireworks/models/deepseek-v4p1-flash-1214',${sha('fixture-only')},128,16,1000,1000,${cap})`)[0];
   assert.equal((await reserve(0.1)).outcome,'budget');
   const {outcome,ticket}=await reserve();assert.equal(outcome,'reserved');
   const [payload]=await tx`select wakaply.insight_prepare(${org},${run},${ticket}) as sent`;
   assert.deepEqual(payload.sent.map(entry=>Object.keys(entry).sort()),[['category','feature','kind','purpose'],['category','feature','kind','purpose']]);
   const [again]=await tx`select wakaply.insight_prepare(${org},${run},${ticket}) as sent`;assert.equal(again.sent,null);
   await tx`select wakaply.insight_consent(${org},${x.id},${x.insight_revision},false,null,null)`;
   const [saved]=await tx`select wakaply.insight_settle(${org},${run},${ticket},20,12,'related','alternative_not_interchangeable') as ok`;
   assert.equal(saved.ok,false);assert.equal((await get()).eligible,2);
   const revoked=await dashboard(proposal.id);
   assert.equal(revoked.target,null);assert.equal(revoked.findings.length,0);assert.equal(revoked.related,1);
   assert.equal(revoked.sources.find(row=>row.id===x.id).consentState,'revoked');
   await denied(s=>s`select wakaply.insight_review(${org},${proposal.id},4,'suggested')`);
   await sale(org,missed({anonymized:true,description:'Edited reusable fixture request'}),y.id);
   assert.equal((await dashboard()).related,0);
   await tx`select wakaply.insight_finish(${org},${run},'interrupted')`;
   const finalRun=(await dashboard()).runs[0];
   assert.equal(finalRun.suggestions,2);assert.equal(finalRun.exact,1);assert.equal(finalRun.ai,1);
   assert.equal((await tx`select wakaply.insight_begin(${org},${run}) as state`)[0].state,'replay');
   await tx`reset role`;assert.equal((await tx`select input_tokens,state from wakaply.ai_usage where id=${ticket}`)[0].input_tokens,20);
   assert.equal((await tx`select state from wakaply.ai_usage where id=${ticket}`)[0].state,'failed');
  });
  await isolated('overlapping confirmations stay separate and reopening removes the affected finding',async({tx,as,alice,createOrg,sale})=>{
   await as(alice);const org=await createOrg();
   const sales=[await sale(org,missed({anonymized:true})),await sale(org,missed({anonymized:true})),await sale(org,missed({anonymized:true}))].sort();
   for(const id of sales){
    const [row]=await tx`select insight_revision from wakaply.missed_sales where id=${id}`;
    await tx`select wakaply.insight_consent(${org},${id},${row.insight_revision},true,'store','reusable')`;
   }
   const rows=await tx`select id,insight_revision as rev from wakaply.missed_sales where organization_id=${org} order by id`;
   const run=randomUUID();await tx`select wakaply.insight_begin(${org},${run})`;
   for(let j=0;j<2;j++){const [a,b]=rows.slice(j,j+2);await tx`select wakaply.insight_exact(${org},${run},${a.id},${b.id},${a.rev},${b.rev})`;}
   const load=async()=>(await tx`select wakaply.insight_dashboard(${org},'overview',null,null) as data`)[0].data;
   const pending=(await load()).pairs;
   for(const pair of pending)await tx`select wakaply.insight_review(${org},${pair.id},0,'confirmed')`;
   const findings=(await load()).findings;
   assert.equal(findings.length,2);assert.ok(findings.every(pair=>pair.overlap));
   assert.equal(new Set(findings.flatMap(pair=>[pair.left.id,pair.right.id])).size,3);
   await tx`select wakaply.insight_review(${org},${pending[0].id},1,'suggested')`;
   assert.equal((await load()).findings.length,1);assert.equal((await load()).findings[0].overlap,false);
   await tx`select wakaply.insight_finish(${org},${run},'completed')`;
   assert.ok((await load()).lastCompleted);
   assert.equal((await load()).runs[0].considered,null); // historical writer did not snapshot the run
  });
  await isolated('AI reservations account for actual usage, isolate consent and deny overspending',async({tx,as,alice,bob,denied,createOrg,sale})=>{
   await tx`reset role`;
   await tx`update wakaply.ai_budget set committed_usd=0, halted=false`;
   await tx`set local role wakaply_runtime`;
   await as(alice);
   const org=await createOrg();
   const allowed=await sale(org,missed({anonymized:true}));
   const unconsented=await sale(org,missed());
   const reserve=async(orgId=null,saleId=null)=> (await tx`select * from wakaply.ai_reserve(
     ${orgId}::uuid,${saleId}::uuid,'accounts/fireworks/models/integration-fictional',
     'category-echo-v1','food',128,16,1000,1000,0.25)`)[0];
   await denied(s=>s`select * from wakaply.ai_usage`);
   await denied(s=>s`select wakaply.ai_category(${org},${unconsented})`);
   const {outcome,reservation}=await reserve(org,allowed);assert.equal(outcome,'reserved');
   assert.equal((await reserve(org,allowed)).outcome,'busy');
   await assert.rejects(app.begin(async competing=>{
    await competing`set local lock_timeout='500ms'`;
    await competing`select * from wakaply.ai_reserve(null,null,'accounts/fireworks/models/integration-fictional',
     'category-echo-v1','food',128,16,1000,1000,0.25)`;
   }),{code:'55P03'});
   await as(bob);
   await denied(s=>s`select wakaply.ai_category(${org},${allowed})`);
   await denied(s=>s`select wakaply.ai_settle(${reservation},20,12,true)`);
   await as();
   assert.equal((await reserve()).outcome,'budget'); // 0.144 + 0.144 > 0.25.
   await as(alice);
   await tx`select wakaply.ai_settle(${reservation},20,12,true)`;
   assert.equal((await reserve(org,allowed)).outcome,'cached');
   await sale(org,missed({anonymized:false}),allowed);
   await denied(s=>s`select * from wakaply.ai_reserve(${org},${allowed},
     'accounts/fireworks/models/integration-fictional','category-echo-v1','food',128,16,1000,1000,0.25)`);
   await as();
   const synthetic=await reserve();
   assert.equal(synthetic.outcome,'reserved'); // Actual cost released 0.112 of the original hold.
   await tx`select wakaply.ai_settle(${synthetic.reservation},129,12,false)`;
   assert.equal((await reserve()).outcome,'budget'); // Unexpected usage beyond the requested bound halts dispatch.
   await tx`reset role`;
   const [ledger]=await tx`select input_tokens,output_tokens,estimated_usd::text,state from wakaply.ai_usage where id=${reservation}`;
   assert.deepEqual(ledger,{input_tokens:20,output_tokens:12,estimated_usd:'0.032000000000',state:'succeeded'});
  });
  await isolated('semantic fixture reservations share the Phase 3.1 cap and cache only valid scoped decisions',async({tx,as,alice,denied})=>{
   await tx`reset role`;await tx`update wakaply.ai_budget set committed_usd=0, halted=false`;await tx`set local role wakaply_runtime`;
   const model='accounts/fireworks/models/integration-fictional',fingerprint=sha(randomUUID());
   const reserve=async()=> (await tx`select * from wakaply.ai_reserve_match(${model},'semantic-fixture-v1',${fingerprint},128,16,1000,1000,0.25)`)[0];
   await as(alice);
   await denied(s=>s`select * from wakaply.ai_reserve_match(${model},'semantic-fixture-v1',${fingerprint},128,16,1000,1000,0.25)`);
   await denied(s=>s`select * from wakaply.ai_evaluation_budget(0.25)`);
   await as();
   await denied(s=>s`select * from wakaply.ai_evaluation_budget(0.26)`,'22023');
   const category=(await tx`select * from wakaply.ai_reserve(null,null,${model},'category-echo-v1','food',128,16,1000,1000,0.25)`)[0];
   assert.equal(category.outcome,'reserved');
   const snapshot=async()=> (await tx`select * from wakaply.ai_evaluation_budget(0.25)`)[0];
   assert.equal(Number((await snapshot()).held_usd),0.144);
   await denied(s=>s`select wakaply.ai_settle_match(${category.reservation},20,12,'equivalent','same_requirements')`);
   assert.equal((await reserve()).outcome,'budget');
   await tx`select wakaply.ai_settle(${category.reservation},20,12,true)`;
   const pending=await reserve();assert.equal(pending.outcome,'reserved');assert.equal((await reserve()).outcome,'busy');
   await denied(s=>s`select wakaply.ai_settle_match(${pending.reservation},20,12,'related','same_requirements')`,'22023');
   await tx`select wakaply.ai_settle_match(${pending.reservation},20,12,'related','alternative_not_interchangeable')`;
   assert.deepEqual(await reserve(),{outcome:'cached',reservation:null,cached:{verdict:'related',reason:'alternative_not_interchangeable'}});
   const finished=await snapshot();
   assert.equal(Number(finished.metered_usd),0.064);assert.equal(Number(finished.remaining_usd),0.186);
   assert.equal(Number(finished.held_usd),0);
  });
  await isolated('postgres.js binding sends objects and rejects scalar or missing submission keys',async({tx,as,alice,denied,createOrg})=>{
   await as(alice);const fixture=privateInput();const raw=JSON.stringify(fixture);const org=await createOrg();
   const [types]=await tx`select jsonb_typeof(${raw}::jsonb) as legacy, jsonb_typeof(${raw}::text::jsonb) as fixed, (${raw}::text::jsonb)->>'key' as key`;
   assert.deepEqual(types,{legacy:'string',fixed:'object',key:fixture.key});
   for(const payload of [tx.json({}),tx.json({key:null}),tx.json({key:'not-a-uuid'}),tx.json(raw)]){
    await denied(s=>s`select wakaply.save_signal(${payload},null,false)`,'22023');
    await denied(s=>s`select wakaply.write_sale(${org},null,${payload},false)`,'22023');
   }
   const [column]=await tx`select is_nullable,column_default from information_schema.columns where table_schema='wakaply' and table_name='demand_signals' and column_name='client_key'`;
   assert.deepEqual(column,{is_nullable:'NO',column_default:null});
  });
  await isolated('unauthorized, cross-user, private, and idempotent requests',async({tx,as,denied,submit,alice,bob})=>{
   const p=privateInput();
   await as();await denied(s=>s`select wakaply.save_signal(${s.json(p)},null,false)`);
   await as(alice);const id=await submit(p);assert.equal(await submit(p),id);
   const rows=await tx`select client_key from wakaply.demand_signals where contributor_id=${alice} and client_key=${p.key}`;
   assert.deepEqual([...rows],[{client_key:p.key}]);
   await submit({...p,key:randomUUID(),description:'Edited private inventory request'},id);
   assert.deepEqual((await tx`select description,client_key from wakaply.demand_signals where id=${id}`)[0],{description:'Edited private inventory request',client_key:p.key});
   await as(bob);assert.equal((await tx`select * from wakaply.demand_signals where id=${id}`).length,0);
   await denied(s=>s`select wakaply.save_signal(${s.json(p)},${id},false)`);
   await denied(s=>s`update wakaply.profiles set platform_admin=true where id=${bob}`);
   assert.equal((await tx`select * from wakaply.public_signals(${id})`).length,0);
  });
  await isolated('organization isolation, invitations, escalation and last owner',async({tx,as,denied,createOrg,invite,alice,bob,clare})=>{
   await as(alice);const org=await createOrg();
   await denied(s=>s`select wakaply.set_member(${org},${alice},'viewer')`,'23514');
   await denied(s=>s`select wakaply.set_member(${org},${alice},null)`,'23514');
   const token=await invite(org,bob,'contributor');
   await as(clare);await denied(s=>s`select wakaply.accept_invitation(${token})`);
   assert.equal((await tx`select * from wakaply.organizations where id=${org}`).length,0);
   await as(bob);assert.equal((await tx`select wakaply.accept_invitation(${token}) as id`)[0].id,org);
   await denied(s=>s`select wakaply.accept_invitation(${token})`);
   await denied(s=>s`select wakaply.set_member(${org},${bob},'owner')`);
   await denied(s=>s`select wakaply.create_invitation(${org},${mail(clare)},'manager',${sha(randomUUID())})`);
   await denied(s=>s`select * from wakaply.export_sales(${org})`);
   await tx`reset role`;
   const expired=sha(randomUUID());await tx`insert into wakaply.invitations(organization_id,email,role,token_hash,invited_by,expires_at) values(${org},${mail(clare)},'viewer',${expired},${alice},now()-interval '1 second')`;
   await tx`set local role wakaply_runtime`;await as(clare);await denied(s=>s`select wakaply.accept_invitation(${expired})`);
   await denied(s=>s`select * from wakaply.export_sales(${org})`);
  });
  await isolated('missed sales persist exactly one signal and respect tenant permissions',async({tx,as,denied,createOrg,invite,sale,alice,bob,clare})=>{
   await as(alice);const org=await createOrg();const token=await invite(org,bob,'contributor');
   await as(bob);await tx`select wakaply.accept_invitation(${token})`;
   const body=missed();const id=await sale(org,body);assert.equal(await sale(org,body),id);
   const [record]=await tx`select id,signal_id from wakaply.missed_sales where id=${id}`;
   assert.equal((await tx`select id from wakaply.demand_signals where id=${record.signal_id} and client_key=${body.key}`).length,1);
   assert.equal((await tx`select id from wakaply.missed_sales where signal_id=${record.signal_id}`).length,1);
   await denied(s=>s`select wakaply.save_signal(${s.json(privateInput({key:body.key}))},null,false)`);
   await as(clare);assert.equal((await tx`select * from wakaply.missed_sales where id=${id}`).length,0);
   await denied(s=>s`select wakaply.delete_sale(${org},${id})`);
   await as(alice);assert.equal((await tx`select * from wakaply.export_sales(${org}) where description='Reusable cooler case'`).length,1);
   await tx`select wakaply.delete_sale(${org},${id})`;assert.equal((await tx`select * from wakaply.export_sales(${org})`).length,0);
   await as(bob);assert.equal(await sale(org,body),id); // Retrying a deleted sale does not resurrect it.
   assert.equal((await tx`select status from wakaply.demand_signals where id=${record.signal_id}`)[0].status,'withdrawn');
  });
  await isolated('consent, moderation, temporary access, fulfillment and withdrawal',async({tx,as,denied,submit,alice,mod})=>{
   await as(alice);await denied(s=>s`select wakaply.save_signal(${s.json(pub({sharing:false}))},null,false)`,'23514');
   const a=await submit(pub({description:`Cool storage on Tuesdays ${uniqueWords()}`}));const b=await submit(pub({description:`Local sewing service ${uniqueWords()}`}));const c=await submit(pub({description:`Shoe repair near the station ${uniqueWords()}`}));
   const [review]=await tx`select id from wakaply.moderation_cases where signal_id=${a}`;
   await as();assert.equal((await tx`select * from wakaply.public_signals(${a})`).length,0);
   await as(mod);await denied(s=>s`select wakaply.moderate(${review.id},'approved','Review passed')`);
   await as(mod,'aal2');
   for(const [id,action] of [[a,'approved'],[b,'rejected'],[c,'approved']]){
    const [item]=await tx`select id from wakaply.moderation_cases where signal_id=${id} and kind='submission'`;
    await tx`select wakaply.moderate(${item.id},${action},'Reviewed for this test')`;
   }
   await as();const [published]=await tx`select * from wakaply.public_signals(${a})`;assert.equal(published.id,a);assert.ok(!('contributor_id' in published));assert.ok(!('email' in published));
   assert.equal((await tx`select * from wakaply.public_signals(${b})`).length,0);
   await as(alice);await tx`select wakaply.transition_signal(${a},'fulfilled')`;await tx`select wakaply.transition_signal(${c},'withdrawn')`;
   assert.equal((await tx`select description from wakaply.demand_signals where id=${c}`)[0].description,'[withdrawn]');
   await as();assert.equal((await tx`select * from wakaply.public_signals(${a})`).length,0);assert.equal((await tx`select * from wakaply.public_signals(${c})`).length,0);
   assert.equal((await tx`select * from wakaply.audit_logs`).length,0);
   await as(mod,'aal2');assert.equal((await tx`select id from wakaply.audit_logs where actor_id=${mod} and event='moderation.approved'`).length,2);
   await denied(s=>s`delete from wakaply.audit_logs`);await denied(s=>s`insert into wakaply.audit_logs(event) values('forged')`);
   await tx`reset role`;await denied(s=>s`delete from wakaply.audit_logs`,'P0001');
  });
  await isolated('device imports retain stable keys, stay private, and cannot be replayed as another source',async({tx,as,denied,submit,sale,createOrg,alice})=>{
   await as(alice);const org=await createOrg();const localId=randomUUID();
   const imported=privateInput({key:importKey('need',localId)});const id=await submit(imported,null,true);assert.equal(await submit(imported,null,true),id);
   assert.equal((await tx`select count(*)::int as n from wakaply.consent_events where signal_id=${id} and purpose='device_import'`)[0].n,1);
   assert.equal((await tx`select * from wakaply.public_signals(${id})`).length,0);
   await denied(s=>s`select wakaply.save_signal(${s.json(imported)},null,false)`);
   await denied(s=>s`select wakaply.save_signal(${s.json(pub())},null,true)`);
   const body=missed({key:importKey(org,localId)});const mid=await sale(org,body,null,true);assert.equal(await sale(org,body,null,true),mid);
   const [result]=await tx`select m.signal_id,d.client_key,d.visibility,s.code from wakaply.missed_sales m join wakaply.demand_signals d on d.id=m.signal_id join wakaply.data_sources s on s.id=d.source_id where m.id=${mid}`;
   assert.equal(result.client_key,body.key);assert.equal(result.visibility,'organization');assert.equal(result.code,'device_import');
   assert.equal((await tx`select count(*)::int as n from wakaply.consent_events where signal_id=${result.signal_id} and purpose='device_import'`)[0].n,1);
   await denied(s=>s`select wakaply.write_sale(${org},null,${s.json(body)},false)`);
   await denied(s=>s`select wakaply.save_signal(${s.json(privateInput({key:body.key}))},null,true)`);
  });
 }finally{await admin.end();await app.end();}
});
