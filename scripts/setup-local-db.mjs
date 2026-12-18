import {randomBytes,createHash,createHmac,pbkdf2Sync} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstat,readFile,open,rename,unlink,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,resolve,normalize} from 'node:path';
import {emitKeypressEvents} from 'node:readline';
import {parseEnv} from 'node:util';
import postgres from 'postgres';
import {migrateDatabase} from './db-migrations.mjs';

export const HOST='127.0.0.1',PORT=54822,ADMIN='wakaply_admin';
export const RUNTIME='wakaply_runtime',MIGRATOR='wakaply_migrator';
const root=fileURLToPath(new URL('../',import.meta.url));
const expectedDatabases=['postgres','template0','template1','wakaply_dev','wakaply_test'];
const managedRoles=[RUNTIME,MIGRATOR];
export const connections={WAKAPLY_DATABASE_URL:[RUNTIME,'wakaply_dev'],WAKAPLY_MIGRATION_URL:[MIGRATOR,'wakaply_dev'],
 WAKAPLY_TEST_DATABASE_URL:[RUNTIME,'wakaply_test'],WAKAPLY_TEST_MIGRATION_URL:[MIGRATOR,'wakaply_test']};
class SetupError extends Error{}
const deny=message=>{throw new SetupError(message);};
const secret=()=>randomBytes(32).toString('base64url');
const client=(username,password,database)=>postgres({host:HOST,port:PORT,username,password,database,ssl:false,max:1,connect_timeout:5,onnotice:()=>{}});

export function checkedUrl(value,key){
 try{
  const [role,database]=connections[key];const url=new URL(value);
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!==HOST||url.port!==String(PORT)||url.pathname!==`/${database}`||url.search||url.hash||decodeURIComponent(url.username)!==role||!url.password)throw Error();
  return decodeURIComponent(url.password);
 }catch{deny(`${key} does not match the dedicated Wakaply target, database, and role. It was not changed.`);}
}
export function environmentPlan(original){
 const values=parseEnv(original);const passwords=new Map();const additions={};
 for(const [key,[role]] of Object.entries(connections)){
  if(!values[key])continue;
  const password=checkedUrl(values[key],key);
  if(passwords.has(role)&&passwords.get(role)!==password)deny('Existing URLs disagree on the password for a shared Wakaply role.');
  passwords.set(role,password);
 }
 const reused=new Set(passwords.keys());
 for(const role of managedRoles)if(!passwords.has(role))passwords.set(role,secret());
 for(const [key,[role,database]] of Object.entries(connections)){
  if(!values[key])additions[key]=`postgresql://${role}:${encodeURIComponent(passwords.get(role))}@${HOST}:${PORT}/${database}`;
 }
 if(values.WAKAPLY_SESSION_KEY&&!/^[A-Za-z0-9_-]{43}$/.test(values.WAKAPLY_SESSION_KEY))deny('The existing WAKAPLY_SESSION_KEY is invalid; replace it deliberately before provisioning.');
 for(const [key,value] of Object.entries({WAKAPLY_ORIGIN:'http://localhost:3001',WAKAPLY_AUTH_MODE:'test',WAKAPLY_TEST_MAIL:'on',WAKAPLY_SESSION_KEY:values.WAKAPLY_SESSION_KEY||secret()})){
  if(!values[key])additions[key]=value;
 }
 if(!Object.keys(additions).length)return {content:original,values,passwords,reused};
 const eol=original.includes('\r\n')?'\r\n':'\n';
 let content=original;
 for(const [key,value] of Object.entries(additions)){
  // Preserve comments, formatting, and nonempty values. Replace a plain blank placeholder; otherwise append.
  const empty=new RegExp(`^(\\s*(?:export[ \\t]+)?${key}[ \\t]*=[ \\t]*)(?:(?:""|'')[ \\t]*)?(#[^\\r\\n]*)?(?=\\r?$)`,'m');
  if(empty.test(content))content=content.replace(empty,(_,prefix,comment)=>`${prefix}${value}${comment?' '+comment:''}`);
  // Also handles an unusual multiline or duplicate blank assignment at the end of the file.
  if(parseEnv(content)[key]!==value)content+=`${content&&!content.endsWith('\n')?eol:''}${key}=${value}${eol}`;
 }
 const merged=parseEnv(content);
 for(const [key,value] of Object.entries(values))if(value&&merged[key]!==value)deny('Provisioning would change an existing environment value.');
 for(const [key,value] of Object.entries(additions))if(merged[key]!==value)deny('Unable to safely merge environment settings.');
 return {content,values:merged,passwords,reused};
}

export function scramVerifier(password){
 // Only newly generated ASCII/base64url passwords reach here, so SASLprep is an identity operation.
 if(!/^[A-Za-z0-9_-]{43}$/.test(password))deny('Cannot create a role with a preexisting password; use a generated credential.');
 const salt=randomBytes(16),iterations=4096;
 const salted=pbkdf2Sync(password,salt,iterations,32,'sha256');
 const clientKey=createHmac('sha256',salted).update('Client Key').digest();
 const stored=createHash('sha256').update(clientKey).digest('base64');
 const server=createHmac('sha256',salted).update('Server Key').digest('base64');
 return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${stored}:${server}`;
}

function promptPassword(){
 const input=process.stdin,output=process.stdout;
 if(!input.isTTY||!output.isTTY||typeof input.setRawMode!=='function')deny('Run interactively in a PowerShell console. Passwords are not accepted as arguments or piped input.');
 return new Promise((res,rej)=>{
  let password='';const oldRaw=input.isRaw;
  function done(cancelled){
   input.removeListener('keypress',key);input.setRawMode(oldRaw);input.pause();output.write('\n');
   if(cancelled||!password)rej(new SetupError('Password entry cancelled or empty.'));else res(password);
   password='';
  }
  function key(text,event){
   if(event.ctrl&&event.name==='c'||event.name==='escape')return done(true);
   if(event.name==='return'||event.name==='enter')return done(false);
   if(event.name==='backspace')password=Array.from(password).slice(0,-1).join('');
   else if(text&&!event.ctrl&&!event.meta&&!/[\x00-\x1f\x7f]/.test(text)&&password.length+text.length<=1024)password+=text;
  }
  output.write('Password for wakaply_admin (hidden): ');
  emitKeypressEvents(input);input.setRawMode(true);input.on('keypress',key);input.resume();
 });
}

function gitGuard(){
 const run=args=>{try{return {status:0,text:execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true})};}catch(error){return {status:error.status};}};
 const ignored=run(['check-ignore','--','.env.local','.env.local.wakaply-setup.lock','.env.local.wakaply-setup.private']);
 if(ignored.status!==0||ignored.text.trim().split(/\r?\n/).length!==3||run(['ls-files','--error-unmatch','--','.env.local']).status!==1)deny('Ensure the .env.local file and its temporary files are ignored and untracked before provisioning.');
}
async function readEnvironment(path){
 try{const info=await lstat(path);if(!info.isFile()||info.nlink!==1)deny('Refusing a linked or non-regular .env.local file.');return await readFile(path,'utf8');}
 catch(error){if(error.code==='ENOENT')return '';throw error;}
}
async function writePrivateEnv(path,original,content){
 if(await readEnvironment(path)!==original)deny('.env.local changed during provisioning. Retry after reviewing it.');
 const tmp=`${path}.${randomBytes(8).toString('hex')}.private`;
 const fd=await open(tmp,'wx',0o600);
 try{
  if(process.platform==='win32'){
   const system=join(process.env.SystemRoot??'C:\\Windows','System32');
   const identity=execFileSync(join(system,'whoami.exe'),['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true});
   const sid=identity.match(/S-1-\d+(?:-\d+)+/)?.[0];if(!sid)deny('Could not determine the Windows account for the environment-file ACL.');
   execFileSync(join(system,'icacls.exe'),[tmp,'/inheritance:r','/grant:r',`*${sid}:(F)`],{stdio:'ignore',windowsHide:true});
  }
  await fd.writeFile(content,{encoding:'utf8'});await fd.sync();await fd.close();
  if(await readEnvironment(path)!==original)deny('.env.local changed during provisioning. Retry after reviewing it.');
  await rename(tmp,path);
 }finally{await fd.close().catch(()=>{});await unlink(tmp).catch(()=>{});}
}
const canonical=path=>{const p=normalize(path).replace(/[\\/]+$/,'');return process.platform==='win32'?p.toLowerCase():p;};
async function assertCluster(sql){
 if(!process.env.LOCALAPPDATA)deny('LOCALAPPDATA is required to identify the dedicated Wakaply directory.');
 let expected;
 try{expected=await realpath(join(process.env.LOCALAPPDATA,'Wakaply','postgres-data'));}
 catch{deny('The dedicated Wakaply data directory was not found.');}
 const [actual]=await sql`select current_database() as db,current_user as username,host(inet_server_addr()) as host,inet_server_port() as port,
  current_setting('data_directory') as directory,current_setting('server_version_num')::integer as version,current_setting('is_superuser') as privileged,
  current_setting('password_encryption') as password_encryption,
  exists(select 1 from pg_catalog.pg_authid where rolname=current_user and rolpassword like 'SCRAM-SHA-256$%') as scram`;
 if(!actual||actual.db!=='postgres'||actual.username!==ADMIN||actual.host!==HOST||actual.port!==PORT||actual.privileged!=='on'||actual.version<150000||actual.password_encryption!=='scram-sha-256'||!actual.scram)deny('The connection did not identify the expected local SCRAM Wakaply administrator and server.');
 const reported=await realpath(actual.directory).catch(()=>null);
 if(!reported||canonical(reported)!==canonical(expected))deny('The PostgreSQL data directory is not the dedicated Wakaply directory. Nothing was changed.');
 const dbs=await sql`select datname,pg_get_userbyid(datdba) as owner from pg_catalog.pg_database`;
 if(dbs.some(row=>!expectedDatabases.includes(row.datname)))deny('Unexpected databases exist in this instance. Provisioning was refused.');
 for(const row of dbs)if(row.datname.startsWith('wakaply_')&&row.owner!==MIGRATOR)deny('An existing Wakaply database has an unexpected owner. It was not changed.');
 return {dbs,version:actual.version};
}

async function provision(){
 gitGuard();
 const path=join(root,'.env.local'), lockPath=`${path}.wakaply-setup.lock`;
 let lock;try{lock=await open(lockPath,'wx',0o600);}catch(error){if(error.code==='EEXIST')deny('Another setup is running or a setup lock remains. Review before removing the lock.');throw error;}
 let connection,sql,stage='configuration';
 try{
  const original=await readEnvironment(path),plan=environmentPlan(original);
  stage='administrator authentication / cluster verification';
  connection=client(ADMIN,await promptPassword(),'postgres');sql=await connection.reserve();
  await assertCluster(sql);
  const [guard]=await sql`select pg_try_advisory_lock(5244963) as locked`;
  if(!guard.locked)deny('Another Wakaply provisioning process holds the database setup lock.');
  // Refresh after obtaining the advisory lock, without contacting any application database.
  const catalog=await assertCluster(sql);const {version}=catalog;const existing=new Set(catalog.dbs.map(row=>row.datname));
  const roles=await sql`select rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolinherit,rolreplication,rolbypassrls,
   coalesce(rolpassword like 'SCRAM-SHA-256$%',false) as scram from pg_catalog.pg_authid where rolname in (${RUNTIME},${MIGRATOR})`;
  for(const role of roles){
   if(!role.rolcanlogin||role.rolsuper||role.rolcreatedb||role.rolcreaterole||role.rolinherit||role.rolreplication||role.rolbypassrls||!role.scram)deny('An existing Wakaply role has unexpected privileges or authentication. It was not changed.');
   if(!plan.reused.has(role.rolname))deny('An existing Wakaply role has no matching configured credential. Provisioning will not reset it.');
  }
  const memberships=await sql`select parent.rolname as parent,member.rolname as member from pg_catalog.pg_auth_members m
   join pg_catalog.pg_roles parent on parent.oid=m.roleid join pg_catalog.pg_roles member on member.oid=m.member
   where parent.rolname in (${RUNTIME},${MIGRATOR}) or member.rolname in (${RUNTIME},${MIGRATOR})`;
  if(memberships.some(row=>row.parent!==RUNTIME||row.member!==MIGRATOR))deny('An existing Wakaply role has unexpected memberships. Nothing was changed.');
  const checkMembership=async()=>{
   if(version<160000)return;
   const grants=await sql`select m.inherit_option,m.set_option,m.admin_option from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid
    join pg_catalog.pg_roles u on u.oid=m.member where p.rolname=${RUNTIME} and u.rolname=${MIGRATOR}`;
   if(grants.length!==1||grants[0].inherit_option||!grants[0].set_option||grants[0].admin_option)deny('The migrator must have only SET permission on the runtime role.');
  };
  if(memberships.length)await checkMembership();
  stage='existing credential verification';
  for(const role of roles){
   let verified=false;
   for(const name of ['postgres',...['wakaply_dev','wakaply_test'].filter(db=>existing.has(db))]){
    const probe=client(role.rolname,plan.passwords.get(role.rolname),name);
    try{await probe`select 1`;verified=true;break;}
    catch(error){if(error.code!=='42501')throw error;}
    finally{await probe.end({timeout:5});}
   }
   if(!verified)deny('An existing role could not be verified without changing its access.');
  }
  // If a prior run already wrote generated credentials before interruption, reuse them to complete absent roles.
  const missing=managedRoles.filter(role=>!roles.some(row=>row.rolname===role));
  const verifiers=new Map(missing.map(role=>[role,scramVerifier(plan.passwords.get(role))]));
  stage='private environment file';
  if(plan.content!==original)await writePrivateEnv(path,original,plan.content);
  stage='role and database provisioning';
  for(const role of missing){
   // These identifiers are constants and the interpolated literal is a generated SCRAM verifier, never a plaintext password.
   await sql.unsafe(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${verifiers.get(role)}'`);
  }
  if(!memberships.length)await sql.unsafe(`GRANT ${RUNTIME} TO ${MIGRATOR}${version>=160000?' WITH INHERIT FALSE, SET TRUE':''}`);
  await checkMembership();
  for(const db of ['wakaply_dev','wakaply_test']){
   if(!existing.has(db))await sql.unsafe(`CREATE DATABASE ${db} OWNER ${MIGRATOR} TEMPLATE template0`);
   await sql.unsafe(`REVOKE CONNECT, TEMPORARY, CREATE ON DATABASE ${db} FROM PUBLIC`);
   await sql.unsafe(`GRANT CONNECT ON DATABASE ${db} TO ${RUNTIME}`);
  }
  stage='migrations and isolated test authentication';
  for(const key of ['WAKAPLY_MIGRATION_URL','WAKAPLY_TEST_MIGRATION_URL']){
   await migrateDatabase(plan.values[key],{testAuth:true});
  }
  console.log('Dedicated Wakaply development and test databases provisioned. Existing credentials were not rotated.');
  console.log('Run npm.cmd run db:verify to verify database permissions and integration tests.');
 }catch(error){
  if(error instanceof SetupError)throw error;
  const code=typeof error?.code==='string'&&/^[A-Z0-9_]{3,20}$/.test(error.code)?` (${error.code})`:'';
  deny(`Wakaply setup stopped during ${stage}${code}. Review the dedicated configuration and rerun; credentials were not printed.`);
 }finally{
  if(sql)sql.release();
  if(connection)await connection.end({timeout:5}).catch(()=>{});
  await lock.close().catch(()=>{});await unlink(lockPath).catch(()=>{});
 }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await provision();}catch(error){console.error(error instanceof SetupError?error.message:'Wakaply provisioning stopped safely. Check the console, Git, and local database configuration.');process.exitCode=1;}
}