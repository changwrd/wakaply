import {randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,unlinkSync,rmSync,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,sep} from 'node:path';
import postgres from 'postgres';
import {migrateDatabase} from './db-migrations.mjs';

const bin=process.argv[2];if(!bin)throw new Error('Specify the directory containing initdb.exe and postgres.exe');
mkdirSync('test-results',{recursive:true});
const root=realpathSync('test-results'),sandbox=mkdtempSync(join(root,'phase342c-db-'));
const data=join(sandbox,'data'),pwfile=join(sandbox,'bootstrap');
const secret=randomBytes(24).toString('hex'),migrator=randomBytes(24).toString('hex'),runtime=randomBytes(24).toString('hex');
const children=[];let mock,db,admin;
const listen=handler=>new Promise((res,rej)=>{const server=createServer(handler);server.on('error',rej);server.listen(0,'127.0.0.1',()=>res(server));});
const portOf=server=>server.address().port;
const unusedPort=async()=>{const server=await listen();const port=portOf(server);await new Promise(resolve=>server.close(resolve));return port;};
const pgPort=await unusedPort(),webPort=await unusedPort();
const origin=port=>`http://127.0.0.1:${port}`;
const link=(user,pass,db)=>`postgres://${user}:${pass}@127.0.0.1:${pgPort}/${db}`;
function run(file,args){const result=spawnSync(join(bin,file),args,{windowsHide:true,encoding:'utf8',timeout:60000});if(result.status!==0)throw Error(`${file} failed: ${result.stderr?.slice(0,240)??result.error?.code}`);}
function start(exe,args,env=process.env){const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);return child;}
function ready(child,pattern){return new Promise((resolve,reject)=>{let tail='';const timer=setTimeout(()=>reject(Error('Fixture service failed to become ready')),40000);
 const collect=bytes=>{tail=(tail+bytes).slice(-3000);if(pattern.test(tail)){clearTimeout(timer);resolve();}};
 child.stdout.on('data',collect);child.stderr.on('data',collect);child.once('error',error=>{clearTimeout(timer);reject(error);});
 child.once('exit',code=>{clearTimeout(timer);reject(Error(`Fixture service exited (${code}): ${tail.slice(-320)}`));});});}
const userId=randomUUID(),email='mfa-fixture@example.invalid';
const token=(aal,extra={})=>`fixture.${Buffer.from(JSON.stringify({sub:userId,aal,...extra})).toString('base64url')}.isolated`;
const access1=token('aal1'),access2=token('aal2');
const factorId=randomUUID(),challengeId=randomUUID();
const qr='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#fff"/><rect x="8" y="8" width="24" height="24" fill="#000"/><rect x="48" y="8" width="24" height="24" fill="#000"/><rect x="8" y="48" width="24" height="24" fill="#000"/><rect x="44" y="44" width="8" height="8" fill="#000"/></svg>').toString('base64');
let enrolled=false,verified=false;
const user=()=>({id:userId,email,email_confirmed_at:'2026-12-19T00:00:00Z',identities:[{provider:'email'}],
 factors:enrolled?[{id:factorId,factor_type:'totp',status:verified?'verified':'unverified',friendly_name:'Wakaply'}]:[]});
const session=(access,refresh='mock-refresh')=>({access_token:access,refresh_token:refresh,expires_in:3600});
try{
 writeFileSync(pwfile,secret+'\n',{mode:0o600,flag:'wx'});
 run('initdb.exe',['-D',data,'--username=localtest','--pwfile='+pwfile,'--auth=scram-sha-256','--encoding=UTF8','--no-locale']);unlinkSync(pwfile);
 const pg=start(join(bin,'postgres.exe'),['-D',data,'-h','127.0.0.1','-p',String(pgPort)]);
 await ready(pg,/ready to accept connections/);
 const bootstrap=postgres(link('localtest',secret,'postgres'),{max:1,onnotice:()=>{}});
 try{await bootstrap.unsafe(`CREATE ROLE wakaply_runtime LOGIN NOINHERIT PASSWORD '${runtime}'`);
  await bootstrap.unsafe(`CREATE ROLE wakaply_migrator LOGIN NOINHERIT PASSWORD '${migrator}'`);
  await bootstrap`GRANT wakaply_runtime TO wakaply_migrator`;await bootstrap`CREATE DATABASE wakaply_test OWNER wakaply_migrator`;
 }finally{await bootstrap.end();}
 const migrationUrl=link('wakaply_migrator',migrator,'wakaply_test'),runtimeUrl=link('wakaply_runtime',runtime,'wakaply_test');
 await migrateDatabase(migrationUrl,{onApplied:name=>console.log('Applied '+name)});
 admin=postgres(migrationUrl,{max:1,prepare:false,onnotice:()=>{}});
 db=postgres(runtimeUrl,{max:2,prepare:false,onnotice:()=>{}});
 await admin`insert into wakaply.profiles(id,email,display_name,platform_admin) values(${userId},${email},'MFA Fixture',true)`;
 mock=await listen(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='POST'&&req.url==='/auth/v1/token?grant_type=password'){
   let body='';for await(const chunk of req)body+=chunk;const data=JSON.parse(body);
   if(data.email===email&&data.password==='Isolated fixture password!'){res.end(JSON.stringify(session(access1)));return;}
   res.statusCode=401;res.end(JSON.stringify({error:'authFailed'}));return;
  }
  if(req.method==='POST'&&(req.url?.startsWith('/auth/v1/signup?')||req.url?.startsWith('/auth/v1/recover?'))){
   req.resume();res.end('{}');return;
  }
  if(req.method==='POST'&&req.url==='/auth/v1/verify'){
   let body='';for await(const chunk of req)body+=chunk;const entry=JSON.parse(body);
   if(entry.type==='recovery'&&entry.token_hash==='fictional-recovery-token'){res.end(JSON.stringify(session(access1)));return;}
   res.statusCode=400;res.end('{}');return;
  }
  if(req.method==='PUT'&&req.url==='/auth/v1/user'&&req.headers.authorization===`Bearer ${access1}`){
   req.resume();res.end(JSON.stringify(user()));return;
  }
  if(req.method==='GET'&&req.url==='/auth/v1/user'){
   const bearer=req.headers.authorization;
   if(bearer===`Bearer ${access1}`||bearer===`Bearer ${access2}`){res.end(JSON.stringify(user()));return;}
   res.statusCode=401;res.end('{}');return;
  }
  if(req.method==='POST'&&req.url==='/auth/v1/factors'){
   if(enrolled){res.statusCode=422;res.end(JSON.stringify({error_code:'mfa_factor_name_conflict'}));return;}
   enrolled=true;res.end(JSON.stringify({id:factorId,factor_type:'totp',friendly_name:'Wakaply',
    totp:{secret:'JBSWY3DPEHPK3PXP',qr_code:qr,uri:'otpauth://totp/Wakaply:mfa-fixture?secret=JBSWY3DPEHPK3PXP'}}));return;
  }
  if(req.method==='POST'&&req.url===`/auth/v1/factors/${factorId}/challenge`){
   if(!enrolled){res.statusCode=400;res.end(JSON.stringify({error:'mfaDuplicate'}));return;}
   res.end(JSON.stringify({id:challengeId}));return;
  }
  if(req.method==='POST'&&req.url===`/auth/v1/factors/${factorId}/verify`){
   let body='';for await(const chunk of req)body+=chunk;const data=JSON.parse(body);
   if(data.code==='123456'){verified=true;res.end(JSON.stringify(session(access2,'mock-rotated')));return;}
   if(data.code==='654321'){res.statusCode=422;res.end(JSON.stringify({error_code:'mfa_challenge_expired'}));return;}
   res.statusCode=422;res.end(JSON.stringify({error_code:'mfa_verification_failed'}));return;
  }
  if(req.method==='POST'&&req.url?.startsWith('/auth/v1/logout?scope=')){res.statusCode=204;res.end();return;}
  res.statusCode=404;res.end('{}');
 });
 const webOrigin=`http://localhost:${webPort}`;
 const app=start(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(webPort)],{
  ...process.env,NEXT_TELEMETRY_DISABLED:'1',WAKAPLY_DATABASE_URL:runtimeUrl,WAKAPLY_SESSION_KEY:randomBytes(32).toString('base64url'),
  WAKAPLY_AUTH_MODE:'supabase',SUPABASE_URL:origin(portOf(mock)),SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_mock',WAKAPLY_ORIGIN:webOrigin,
  WAKAPLY_PUBLIC_CLUSTERING_ENABLED:'off',WAKAPLY_PUBLIC_EVIDENCE_ENABLED:'off',WAKAPLY_INSIGHTS_ENABLED:'off',WAKAPLY_AI_ENABLED:'off',FIREWORKS_API_KEY:''
 });
 app.stdout.pipe(process.stdout);app.stderr.pipe(process.stderr);
 await ready(app,/Ready in/);
 const playwright=start(process.execPath,['node_modules/playwright/cli.js','test','mfa.spec.ts','google-oauth.spec.ts','origin.spec.ts',
  '--workers=1','--trace=off','--output=test-results/phase342c-browser'],{
  ...process.env,PLAYWRIGHT_AUTH_ORIGIN:webOrigin,PLAYWRIGHT_AUTH_EMAIL:email
 });
 playwright.stdout.pipe(process.stdout);playwright.stderr.pipe(process.stderr);
 process.exitCode=await new Promise((resolve,reject)=>{playwright.once('error',reject);playwright.once('exit',code=>resolve(code??1));});
}finally{
 await db?.end({timeout:3});await admin?.end({timeout:3});mock?.close();
 for(const child of children.slice().reverse())if(child.exitCode===null&&child.signalCode===null){
  const closed=new Promise(resolve=>child.once('close',resolve));child.kill();await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,2500))]);
 }
 if(realpathSync(sandbox).startsWith(root+sep))try{rmSync(sandbox,{recursive:true,force:true,maxRetries:2});}catch{console.warn('Disposable fixture files retained in test-results.');}
}
