import {randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,unlinkSync,rmSync,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,sep} from 'node:path';
import postgres from 'postgres';
import {migrateDatabase} from './db-migrations.mjs';
import {saveDemandSignal} from '../src/phase2/demand-writes.ts';
import {executeClusterPlan} from '../src/evidence/cluster-engine.ts';

// Creates a disposable PostgreSQL database, runs the real integration suite,
// then seeds an isolated public-evidence fixture and launches the built app
// with loopback mock Supabase authentication for browser verification.
const bin=process.argv[2];if(!bin)throw new Error('Specify the directory containing initdb.exe and postgres.exe');
const clusters=process.argv.includes('--clusters');
const clusterPublication=clusters&&process.argv.includes('--cluster-publication');
const discovery=process.argv.includes('--discovery');
const interactiveReports=discovery&&process.argv.includes('--reports');
const finalDiscovery=discovery&&process.argv.includes('--final-discovery');
mkdirSync('test-results',{recursive:true});
const root=realpathSync('test-results'),sandbox=mkdtempSync(join(root,'phase341-db-'));
const data=join(sandbox,'data'),pwfile=join(sandbox,'bootstrap');
const password=()=>randomBytes(24).toString('hex');
const secret=password(),migratorPassword=password(),runtimePassword=password();
const children=[];
const listen=handler=>new Promise((res,rej)=>{const server=createServer(handler);server.on('error',rej);server.listen(0,'127.0.0.1',()=>res(server));});
const portOf=server=>server.address().port;
async function unusedPort(){const server=await listen();const port=portOf(server);await new Promise(resolve=>server.close(resolve));return port;}
const origin=port=>`http://127.0.0.1:${port}`;
const pgPort=await unusedPort(),webPort=await unusedPort(),webOrigin=`http://localhost:${webPort}`;
const link=(user,pass,db)=>`postgres://${user}:${pass}@127.0.0.1:${pgPort}/${db}`;
function run(file,args){const result=spawnSync(join(bin,file),args,{windowsHide:true,encoding:'utf8',timeout:60000});if(result.status!==0)throw Error(`${file} failed: ${result.stderr?.slice(0,240)??result.error?.code}`);}
function start(exe,args,env=process.env){const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);return child;}
function ready(child,pattern){return new Promise((resolve,reject)=>{let tail='';const timer=setTimeout(()=>reject(Error('Fixture service failed to become ready')),40000);
 const collect=bytes=>{tail=(tail+bytes).slice(-3000);if(pattern.test(tail)){clearTimeout(timer);resolve();}};
 child.stdout.on('data',collect);child.stderr.on('data',collect);child.once('error',error=>{clearTimeout(timer);reject(error);});
 child.once('exit',code=>{clearTimeout(timer);reject(Error(`Fixture service exited (${code}): ${tail.slice(-320)}`));});
});}
const queryFor=tx=>(text,...args)=>tx.unsafe(text,args);
const makeUser=(name,admin=false)=>{const id=randomUUID();return {id,email:`${name}@fixture.invalid`,name,admin,token:`fixture.${Buffer.from(JSON.stringify({sub:id,aal:admin?'aal2':'aal1'})).toString('base64url')}.isolated`};};
const admin=makeUser('evidence-admin',true),contributor=makeUser('evidence-contributor');
const authUsers=[admin,contributor];
let mock,db,seedAdmin;
try{
 writeFileSync(pwfile,secret+'\n',{mode:0o600,flag:'wx'});
 run('initdb.exe',['-D',data,'--username=localtest','--pwfile='+pwfile,'--auth=scram-sha-256','--encoding=UTF8','--no-locale']);unlinkSync(pwfile);
 const postgresProcess=start(join(bin,'postgres.exe'),['-D',data,'-h','127.0.0.1','-p',String(pgPort)]);
 await ready(postgresProcess,/ready to accept connections/);
 const bootstrap=postgres(link('localtest',secret,'postgres'),{max:1,onnotice:()=>{}});
 try{
  await bootstrap.unsafe(`CREATE ROLE wakaply_runtime LOGIN NOINHERIT PASSWORD '${runtimePassword}'`);
  await bootstrap.unsafe(`CREATE ROLE wakaply_migrator LOGIN NOINHERIT PASSWORD '${migratorPassword}'`);
  await bootstrap`GRANT wakaply_runtime TO wakaply_migrator`;
  await bootstrap`CREATE DATABASE wakaply_test OWNER wakaply_migrator`;
 }finally{await bootstrap.end();}
 const migrationUrl=link('wakaply_migrator',migratorPassword,'wakaply_test'),runtimeUrl=link('wakaply_runtime',runtimePassword,'wakaply_test');
 await migrateDatabase(migrationUrl,{onApplied:name=>console.log('Applied '+name)});

 // First run the complete real PostgreSQL integration suite against the disposable database.
 const integration=spawnSync(process.execPath,['--test','tests/integration/database.test.mjs'],{
  cwd:process.cwd(),windowsHide:true,stdio:'inherit',timeout:180000,env:{...process.env,
   WAKAPLY_TEST_MIGRATION_URL:migrationUrl,WAKAPLY_TEST_DATABASE_URL:runtimeUrl}
 });
 if(integration.status!==0)throw Error('Public-evidence integration suite failed');

 if(!process.argv.includes('--db-only')){
 seedAdmin=postgres(migrationUrl,{max:1,prepare:false,onnotice:()=>{}});
 db=postgres(runtimeUrl,{max:2,prepare:false,onnotice:()=>{}});
 const as=async(user,fn,aal=user.admin?'aal2':'aal1')=>db.begin(async tx=>{
  await tx`select set_config('wakaply.actor',${user.id},true),set_config('wakaply.aal',${aal},true)`;return fn(tx);
 });
 const profiles=[admin,contributor,...Array.from({length:4},(_,index)=>makeUser(`evidence-peer-${index}`))];
 for(const user of profiles)await seedAdmin`insert into wakaply.profiles(id,email,display_name,platform_admin) values(${user.id},${user.email},${user.name},${user.admin})`;
 const sources=[];const topic='food-storage';const epoch='2024-10-01';
 for(const [index,user] of profiles.slice(1).entries()){
  const signal=(await as(user,tx=>saveDemandSignal(queryFor(tx),{
   key:randomUUID(),description:clusters?'Fictional cabinet with standardized requirements':`Fictional storage fixture ${index+1}`,category:'food',kind:'product',country:'NG',location:'Fixture district',
   quantity:String(index+1),budget:String(410+index*35),currency:index===4&&!discovery?'USD':'NGN',budgetUnit:'unit',urgency:'soon',
   language:clusters?'en':['en','fr','ar','he','zh'][index]??'en',visibility:'private',organization:'',processing:true,sharing:false
  },null,false)))[0].id;
  await seedAdmin`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${signal}`;
  const contribution=(await as(user,tx=>tx`select wakaply.evidence_submit(${signal},${topic},true) as id`))[0].id;
  const queue=(await as(admin,tx=>tx`select wakaply.evidence_admin('all') as data`))[0].data;
  const entry=queue.queue.find(item=>item.revision===contribution);
  await as(admin,tx=>tx`select wakaply.evidence_review(${entry.caseId},'approved','verified')`);
  if(clusters&&(index!==0||discovery)){
   await as(user,tx=>tx`select wakaply.cluster_consent(${contribution},true,'preserve','battery_only')`);
   if(index<4||discovery)await as(admin,tx=>tx`select wakaply.cluster_review_projection(${contribution})`);
  }
  sources.push({user,signal,contribution});
 }
 if(!clusters||clusterPublication||discovery)await seedAdmin`update wakaply.evidence_policy set enabled=true where singleton`;
 if(clusters&&!discovery){
  const entries=[
   ['Fictional portable food storage equipment','en','battery_only'],
   ['Conteneur fictif pour aliments','fr','battery_only'],
   ['Fiktive Ausrüstung zur Lebensmittelaufbewahrung','de','unspecified']
  ];
  for(const [index,[description,language,requirement]] of entries.entries()){
   const user=makeUser(`cluster-alt-${index}`);
   await seedAdmin`insert into wakaply.profiles(id,email) values(${user.id},${user.email})`;
   const id=(await as(user,tx=>saveDemandSignal(queryFor(tx),{key:randomUUID(),description,category:'food',kind:'product',
    country:'FR',location:'Fixture district',currency:'EUR',budgetUnit:'unit',urgency:'soon',language,
    visibility:'private',organization:'',processing:true,sharing:false},null,false)))[0].id;
   await seedAdmin`update wakaply.demand_signals set created_at='2024-10-12 00:00+00' where id=${id}`;
   const [{rev}]=await as(user,tx=>tx`select wakaply.evidence_submit(${id},${topic},true) as rev`);
   const [{data:review}]=await as(admin,tx=>tx`select wakaply.evidence_admin('all') as data`);
   await as(admin,tx=>tx`select wakaply.evidence_review(${review.queue.find(row=>row.revision===rev).caseId},'approved','verified')`);
   await as(user,tx=>tx`select wakaply.cluster_consent(${rev},true,'preserve',${requirement})`);
   await as(admin,tx=>tx`select wakaply.cluster_review_projection(${rev})`);
  }
  const model='accounts/fireworks/models/deepseek-v4p1-flash-1214';
  const plan=(await as(admin,tx=>tx`select wakaply.cluster_plan('FR',${epoch}::date) as data`)).slice(0,2).map(row=>row.data);
  let calls=0;
  const outcome=await executeClusterPlan(plan,{key:'isolated-not-a-real-key',model,pricedModel:model,input:2048,output:128,inputRate:'0.15',outputRate:'0.6',cap:'0.25',timeout:1000},{
   book:async (p,digest)=>(await as(admin,tx=>tx`select * from wakaply.cluster_book(${p.left},${p.right},'ai',${digest},${model},2048,128,0.15,0.6,0.25)`))[0],
   prepare:async ticket=>(await as(admin,tx=>tx`select wakaply.cluster_prepare(${ticket}) as data`))[0].data,
   settle:async (ticket,usage,result)=>(await as(admin,tx=>tx`select wakaply.cluster_settle(${ticket},${usage?.prompt_tokens??null},
    ${usage?.completion_tokens??null},${result?.verdict??null},${result?.reason??null}) as ok`))[0].ok
  },async()=>{
   const classification=calls++===0?{verdict:'related',reason:'alternative_not_interchangeable',evidence:'supported',purpose:'overlap',requirements:'unclear'}:
    {verdict:'insufficient_evidence',reason:'ambiguous_details',evidence:'material_gap',purpose:'unclear',requirements:'unclear'};
   return Response.json({usage:{prompt_tokens:100,completion_tokens:40,total_tokens:140},choices:[{finish_reason:'stop',message:{content:JSON.stringify(classification)}}]});
  });
  if(outcome!=='completed'||calls!==2)throw Error('Isolated mocked cluster fixture did not complete');
 }
 if(discovery){
  const ids=sources.map(source=>source.contribution);
  const [{id:groupId}]=await as(admin,tx=>tx`select wakaply.cluster_group_create(string_to_array(${ids.join(',')},',')::uuid[]) as id`);
  await as(admin,tx=>tx`select wakaply.cluster_group_decide(${groupId},'confirm',0)`);
  await as(admin,tx=>tx`select wakaply.cluster_publish(${groupId},1,'NG',${epoch}::date)`);
 }

 mock=await listen(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='POST'&&req.url==='/auth/v1/token?grant_type=password'){
   let body='';for await(const chunk of req)body+=chunk;
   const user=authUsers.find(candidate=>candidate.email===JSON.parse(body).email);
   if(user){res.end(JSON.stringify({access_token:user.token,refresh_token:'mock-only',expires_in:3600}));return;}
  }
  if(req.method==='GET'&&req.url==='/auth/v1/user'){
   const user=authUsers.find(candidate=>req.headers.authorization===`Bearer ${candidate.token}`);
   if(user){res.end(JSON.stringify({id:user.id,email:user.email,email_confirmed_at:'2026-12-18T00:00:00Z',identities:[{provider:'email'}]}));return;}
  }
  res.statusCode=401;res.end('{}');
 });
 const app=start(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(webPort)],{
  ...process.env,NEXT_TELEMETRY_DISABLED:'1',WAKAPLY_DATABASE_URL:runtimeUrl,WAKAPLY_SESSION_KEY:randomBytes(32).toString('base64url'),
  WAKAPLY_AUTH_MODE:'supabase',SUPABASE_URL:origin(portOf(mock)),SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_mock',WAKAPLY_ORIGIN:webOrigin,
  WAKAPLY_AI_ENABLED:'off',WAKAPLY_INSIGHTS_ENABLED:'off',WAKAPLY_PUBLIC_CLUSTERING_ENABLED:'off',
  WAKAPLY_PUBLIC_EVIDENCE_ENABLED:clusters&&!clusterPublication&&!discovery?'off':'on',FIREWORKS_API_KEY:''
 });
 app.stdout.pipe(process.stdout);app.stderr.pipe(process.stderr);
 await ready(app,/Ready in/);
 const specs=finalDiscovery?['discover-published.spec.ts','navigation.spec.ts','phase-one.spec.ts']:
  [discovery?'discover-published.spec.ts':clusters?'public-cluster-review.spec.ts':'public-evidence.spec.ts'];
 const playwright=start(process.execPath,['node_modules/playwright/cli.js','test',...specs,'--workers=1','--trace=off',
  finalDiscovery?'--output=test-results/phase343d-browser':interactiveReports?'--output=test-results/phase343c-browser':discovery?'--output=test-results/phase343b-browser':clusterPublication?'--output=test-results/phase343a-browser':clusters?'--output=test-results/phase342b-browser':'--output=test-results/phase341-browser'],{
  ...process.env,PLAYWRIGHT_PUBLIC_EVIDENCE_ORIGIN:webOrigin,
  PLAYWRIGHT_CLUSTER_REVIEW:clusters?'on':'off',
  PLAYWRIGHT_CLUSTER_PUBLICATION:clusterPublication?'on':'off',
  PLAYWRIGHT_DISCOVERY:discovery?'on':'off',
  PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE:JSON.stringify({admin:admin.email,contributor:contributor.email,source:sources[0].signal,topic,country:'NG',period:epoch})
 });
 playwright.stdout.pipe(process.stdout);playwright.stderr.pipe(process.stderr);
 process.exitCode=await new Promise((resolve,reject)=>{playwright.once('error',reject);playwright.once('exit',code=>resolve(code??1));});
 }
}finally{
 await db?.end({timeout:3});await seedAdmin?.end({timeout:3});mock?.close();
 for(const child of children.slice().reverse())if(child.exitCode===null&&child.signalCode===null){
  const closed=new Promise(resolve=>child.once('close',resolve));child.kill();await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,2500))]);
 }
 if(realpathSync(sandbox).startsWith(root+sep))try{rmSync(sandbox,{recursive:true,force:true,maxRetries:2});}catch{console.warn('Disposable fixture files retained in test-results.');}
}
