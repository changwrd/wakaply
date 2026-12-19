import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {connections,checkedUrl,HOST,PORT,RUNTIME,MIGRATOR} from './setup-local-db.mjs';

const rlsTables=['profiles','organizations','organization_members','invitations','demand_signals','missed_sales','data_sources','consent_events','moderation_cases','audit_logs','saved_reports','processing_jobs','ai_budget','ai_usage','insight_runs','insight_attempts','insight_pairs','insight_reviews','evidence_policy','evidence_topics','evidence_countries','evidence_blocks','evidence_contributions','evidence_findings','evidence_finding_members','evidence_cluster_consent','evidence_cluster_pairs','evidence_cluster_groups'];
const base=new URL('../',import.meta.url);
let stage='reading .env.local';
try{
 const env=parseEnv(await readFile(new URL('.env.local',base),'utf8'));
 const directory=new URL('db/migrations/',base);
 const files=(await readdir(directory)).filter(name=>/^\d+_.*\.sql$/.test(name)).sort();
 const checksums=new Map(await Promise.all(files.map(async name=>[name,createHash('sha256').update(await readFile(new URL(name,directory),'utf8')).digest('hex')])));
 for(const [key,[role,database]] of Object.entries(connections)){
  stage=`checking ${database} as ${role}`;
  const password=checkedUrl(env[key],key);
  const db=postgres({host:HOST,port:PORT,username:role,password,database,ssl:false,max:1,connect_timeout:5,onnotice:()=>{}});
  try{
   const [row]=await db`select current_database() as db,current_user as username,session_user as login,
    host(inet_server_addr()) as host,inet_server_port() as port,pg_get_userbyid(d.datdba) as owner,
    p.rolsuper,p.rolbypassrls,p.rolcreatedb,p.rolcreaterole,p.rolreplication,p.rolinherit,
    to_regclass('wakaply_test_auth.accounts') is not null as test_accounts,
    to_regclass('wakaply_test_auth.tokens') is not null as test_tokens,
    has_database_privilege(current_user,current_database(),'TEMPORARY') as can_temp,
    has_database_privilege(current_user,current_database(),'CREATE') as can_create,
    pg_has_role(current_user,${MIGRATOR},'MEMBER') as migrator_member
    from pg_catalog.pg_roles p cross join pg_catalog.pg_database d where p.rolname=current_user and d.datname=current_database()`;
   if(!row||row.db!==database||row.username!==role||row.login!==role||row.host!==HOST||row.port!==PORT||row.owner!==MIGRATOR||row.rolsuper||row.rolbypassrls||row.rolcreatedb||row.rolcreaterole||row.rolreplication||row.rolinherit||!row.test_accounts||!row.test_tokens)throw Error('role or schema mismatch');
   if(role===RUNTIME){
    if(row.can_temp||row.can_create||row.migrator_member)throw Error('runtime overprivileged');
    const rows=await db`select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='wakaply' and c.relrowsecurity`;
    if(rlsTables.some(name=>!rows.some(item=>item.relname===name)))throw Error('RLS missing');
   }else{
    const tracked=await db`select name,digest from wakaply_meta.migrations`;
    if(tracked.length!==checksums.size||tracked.some(row=>checksums.get(row.name)!==row.digest))throw Error('migration tracking mismatch');
    await db.begin(async tx=>{
     await tx`set local role wakaply_runtime`;
     const [effective]=await tx`select current_user as username`;
     if(effective.username!==RUNTIME)throw Error('cannot assume the test role');
    });
   }
  }finally{await db.end({timeout:5});}
  console.log(`Verified ${database}: ${role}`);
 }
 for(const dep of ['postgres','drizzle-orm']){
  const pkg=JSON.parse(await readFile(new URL(`node_modules/${dep}/package.json`,base),'utf8'));
  console.log(`${dep} ${pkg.version}`);
 }
 stage='running the integration suite';
 // Override inherited database URLs with the four validated local settings. No credentials go on the command line.
 const testEnv={...process.env,...Object.fromEntries(Object.keys(connections).map(key=>[key,env[key]]))};
 const result=spawnSync(process.execPath,['--test','tests/integration/database.test.mjs'],{cwd:fileURLToPath(base),env:testEnv,stdio:'inherit',windowsHide:true});
 if(result.status!==0)throw Error('integration suite failed');
}catch(error){
 if(stage==='reading .env.local'&&(error?.code==='EACCES'||error?.code==='EPERM')){
  console.error('This process cannot read .env.local. Run db:verify from the Windows account that provisioned it; do not loosen the file ACL.');
 }else{
  console.error(`Database verification stopped while ${stage}. Check the dedicated configuration and apply pending migrations to both Wakaply databases. No connection strings were printed.`);
 }
 process.exitCode=1;
}
