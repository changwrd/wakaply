import {randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,unlinkSync,rmSync,mkdirSync,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,sep} from 'node:path';
import postgres from 'postgres';
import {migrateDatabase} from './db-migrations.mjs';
import {writeMissedSale} from '../src/phase2/demand-writes.ts';
import {runInsights} from '../src/insights/engine.ts';
import {seal} from '../src/phase2/session.ts';

// Uses the built app, a disposable PostgreSQL instance, and loopback-only mock Supabase.
// No credentials are loaded; both AI environment switches are forcibly off.
const bin=process.argv[2];if(!bin)throw new Error('Specify the directory containing initdb.exe and postgres.exe');
mkdirSync('test-results',{recursive:true});
const root=realpathSync('test-results'),sandbox=mkdtempSync(join(root,'phase331-db-'));
const data=join(sandbox,'data'),pwfile=join(sandbox,'bootstrap');
const password=()=>randomBytes(24).toString('hex');
const secret=password(),migrator=password(),runtime=password();
const children=[];
const listen=handler=>new Promise((res,rej)=>{const s=createServer(handler);s.on('error',rej);s.listen(0,'127.0.0.1',()=>res(s));});
const portOf=server=>server.address().port;
async function unusedPort(){const s=await listen();const p=portOf(s);await new Promise(r=>s.close(r));return p;}
const origin=port=>`http://127.0.0.1:${port}`;
const pgPort=await unusedPort(),webPort=await unusedPort(),webOrigin=`http://localhost:${webPort}`;
const link=(user,pass,db)=>`postgres://${user}:${pass}@127.0.0.1:${pgPort}/${db}`;
function run(file,args){const r=spawnSync(join(bin,file),args,{windowsHide:true,encoding:'utf8',timeout:60000});if(r.status!==0)throw Error(`${file} failed: ${r.stderr?.slice(0,240)??r.error?.code}`);}
function start(exe,args,env=process.env){const c=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(c);return c;}
function ready(child,pattern){return new Promise((ok,fail)=>{let tail='';const timer=setTimeout(()=>fail(Error('Fixture service failed to become ready')),40000);
 const collect=bytes=>{tail=(tail+bytes).slice(-3000);if(pattern.test(tail)){clearTimeout(timer);ok();}};
 child.stdout.on('data',collect);child.stderr.on('data',collect);child.once('error',err=>{clearTimeout(timer);fail(err);});
 child.once('exit',code=>{clearTimeout(timer);fail(Error(`Fixture service exited (${code}): ${tail.slice(-320)}`));});
});}
const queryFor=tx=>(text,...args)=>tx.unsafe(text,args);
const user=(name)=>({id:randomUUID(),email:`${name}@fixture.invalid`,name,token:''});
const owner=user('dashboard-owner'),viewer=user('dashboard-viewer'),outsider=user('dashboard-outsider');
const users=[owner,viewer,outsider];for(const u of users)u.token=`fixture.${Buffer.from(JSON.stringify({sub:u.id,aal:'aal1'})).toString('base64url')}.isolated`;
const ownerRotated=owner.token.replace(/isolated$/,'rotated');
const sessionKey=randomBytes(32).toString('base64url');
const until=Date.now()+60*60_000;
const accessExpired=refresh=>seal({mode:'supabase',access:owner.token,refresh,until,accessUntil:Date.now()-5000},sessionKey);
const sessions={refreshable:accessExpired('mock-parent'),unrefreshable:accessExpired('mock-rejected')};
const model='accounts/fireworks/models/deepseek-v4p1-flash-1214';
let mock,db;
try{
 writeFileSync(pwfile,secret+'\n',{mode:0o600,flag:'wx'});
 run('initdb.exe',['-D',data,'--username=localtest','--pwfile='+pwfile,'--auth=scram-sha-256','--encoding=UTF8','--no-locale']);unlinkSync(pwfile);
 const pg=start(join(bin,'postgres.exe'),['-D',data,'-h','127.0.0.1','-p',String(pgPort)]);
 await ready(pg,/ready to accept connections/);
 const admin=postgres(link('localtest',secret,'postgres'),{max:1,onnotice:()=>{}});
 try{await admin.unsafe(`CREATE ROLE wakaply_runtime LOGIN NOINHERIT PASSWORD '${runtime}'`);
  await admin.unsafe(`CREATE ROLE wakaply_migrator LOGIN NOINHERIT PASSWORD '${migrator}'`);
  await admin`GRANT wakaply_runtime TO wakaply_migrator`;await admin`CREATE DATABASE wakaply_test OWNER wakaply_migrator`;
 }finally{await admin.end();}
 const migration=link('wakaply_migrator',migrator,'wakaply_test'),runtimeDb=link('wakaply_runtime',runtime,'wakaply_test');
 await migrateDatabase(migration,{onApplied:name=>console.log('Applied '+name)});
 db=postgres(runtimeDb,{max:2});
 const as=(actor,fn)=>db.begin(async tx=>{await tx`select set_config('wakaply.actor',${actor.id},true),set_config('wakaply.aal','aal1',true)`;return fn(tx);});
 for(const u of users)await as(u,tx=>tx`select wakaply.sync_profile(${u.email},'en')`);
 const inviteToken=randomBytes(32).toString('hex');
 const org=(await as(owner,tx=>tx`select wakaply.write_org(null,'Dashboard Fixture Workshop','') as id`))[0].id;
 await as(owner,tx=>tx`select wakaply.create_invitation(${org},${viewer.email},'viewer',${inviteToken})`);
 await as(viewer,tx=>tx`select wakaply.accept_invitation(${inviteToken})`);
 const source=async(description,quantity,budget,anonymized=true)=> (await as(owner,tx=>writeMissedSale(queryFor(tx),org,null,{
  key:randomUUID(),description,quantity,budget,currency:'USD',budgetUnit:'total',country:'NG',location:'Fixture district',
  category:'food',kind:'product',urgency:'soon',language:'en',reason:'Supplier did not stock this fictional item',date:'2026-12-17',anonymized
 },false)))[0].id;
 const names=['Insulated produce cabinet','Temperature-controlled shipping chest','Unconsented spare motor'];
 const ids=[await source(names[0],'1','250'),await source(names[0],'2','480'),await source(names[1],'1','230')];
 const needsEdit=await source(names[2],'4','400',false);
 for(const [idx,id] of ids.entries())await as(owner,async tx=>{
  const [row]=await tx`select insight_revision as rev from wakaply.missed_sales where id=${id}`;
  return tx`select wakaply.insight_consent(${org},${id},${row.rev},true,'store',${idx===2?'manual':'portable'})`;
 });
 const runId=randomUUID();await as(owner,tx=>tx`select wakaply.insight_begin(${org},${runId})`);
 const sources=(await as(owner,tx=>tx`select wakaply.insight_capture(${org},${runId}) as data`)).map(r=>r.data);
 const config={model,pricedModel:model,key:'unused-fixture',input:1024,output:64,inputRate:'0.15',outputRate:'0.60',cap:'0.25',timeout:2000};
 let mocked=0;
 const outcome=await runInsights(sources,config,{
  exact:async({a,b})=>(await as(owner,tx=>tx`select wakaply.insight_exact(${org},${runId},${a.id},${b.id},${a.rev},${b.rev}) as ok`))[0].ok,
  reserve:async({a,b},digest)=>(await as(owner,tx=>tx`select * from wakaply.insight_reserve(${org},${runId},${a.id},${b.id},${a.rev},${b.rev},${model},${digest},1024,64,0.15,0.60,0.25)`))[0],
  prepare:async id=>(await as(owner,tx=>tx`select wakaply.insight_prepare(${org},${runId},${id}) as data`))[0].data,
  settle:async(id,usage,result)=>(await as(owner,tx=>tx`select wakaply.insight_settle(${org},${runId},${id},${usage?.prompt_tokens??null},${usage?.completion_tokens??null},${result?.verdict??null},${result?.reason??null}) as saved`))[0].saved,
 },async()=>{mocked++;return Response.json({usage:{prompt_tokens:80,completion_tokens:20,total_tokens:100},choices:[{finish_reason:'stop',message:{content:JSON.stringify({
  verdict:'related',reason:'alternative_not_interchangeable',purpose:'overlap',evidence:'supported',requirements:'unclear',
 })}}]});});
 if(outcome!=='completed'||mocked!==1)throw Error('Mocked inference fixture did not complete');
 await as(owner,tx=>tx`select wakaply.insight_finish(${org},${runId},'completed')`);
 mock=await listen(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='POST'&&req.url==='/auth/v1/token?grant_type=password'){
   let body='';for await(const chunk of req)body+=chunk;
   const u=users.find(u=>u.email===JSON.parse(body).email);
   if(u){res.end(JSON.stringify({access_token:u.token,refresh_token:'mock-only',expires_in:3600}));return;}
  }
  if(req.method==='POST'&&req.url==='/auth/v1/token?grant_type=refresh_token'){
   let body='';for await(const chunk of req)body+=chunk;
   if(JSON.parse(body).refresh_token==='mock-parent'){
    res.end(JSON.stringify({access_token:ownerRotated,refresh_token:'mock-child',expires_in:3600}));return;
   }
  }
  if(req.method==='GET'&&req.url==='/auth/v1/user'){
   const u=req.headers.authorization===`Bearer ${ownerRotated}`?owner:users.find(u=>req.headers.authorization===`Bearer ${u.token}`);
   if(u){res.end(JSON.stringify({id:u.id,email:u.email,email_confirmed_at:'2026-12-17T00:00:00Z',identities:[{provider:'email'}]}));return;}
  }
  res.statusCode=401;res.end('{}');
 });
 const child=start(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(webPort)],{
  ...process.env,NEXT_TELEMETRY_DISABLED:'1',WAKAPLY_DATABASE_URL:runtimeDb,WAKAPLY_SESSION_KEY:sessionKey,
  WAKAPLY_AUTH_MODE:'supabase',SUPABASE_URL:origin(portOf(mock)),SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_mock',WAKAPLY_ORIGIN:webOrigin,
  WAKAPLY_AI_ENABLED:'off',WAKAPLY_INSIGHTS_ENABLED:'off',FIREWORKS_API_KEY:'',
 });
 await ready(child,/Ready in/);
 const playwright=start(process.execPath,['node_modules/playwright/cli.js','test','insight-dashboard.spec.ts','--workers=1','--trace=off','--output=test-results/phase332-browser'],{
  ...process.env,PLAYWRIGHT_INSIGHTS_ORIGIN:webOrigin,PLAYWRIGHT_INSIGHTS_FIXTURE:JSON.stringify({org,names,needsEdit,sessions,owner:owner.email,viewer:viewer.email,outsider:outsider.email}),
 });
 playwright.stdout.pipe(process.stdout);playwright.stderr.pipe(process.stderr);
 process.exitCode=await new Promise((resolve,reject)=>{playwright.once('error',reject);playwright.once('exit',code=>resolve(code??1));});
}finally{
 await db?.end({timeout:3});mock?.close();
 for(const c of children.slice().reverse())if(c.exitCode===null&&c.signalCode===null){
  const closed=new Promise(r=>c.once('close',r));c.kill();await Promise.race([closed,new Promise(r=>setTimeout(r,2500))]);
 }
 if(realpathSync(sandbox).startsWith(root+sep))try{rmSync(sandbox,{recursive:true,force:true,maxRetries:2});}catch{console.warn('Disposable fixture files retained in test-results.');}
}
