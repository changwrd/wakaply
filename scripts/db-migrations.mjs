import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import postgres from 'postgres';

export async function migrateDatabase(raw,{testAuth=false,onApplied=()=>{}}={}){
 const u=new URL(raw);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||!['/wakaply_dev','/wakaply_test'].includes(u.pathname)||u.username==='wakaply_runtime'||u.search||u.hash)throw Error('Refusing to migrate an unrecognized or nonlocal database.');
 const conn=postgres(raw,{max:1,connect_timeout:5,onnotice:()=>{}});
 try{
  await conn.begin(async tx=>{
   await tx`select pg_advisory_xact_lock(5244962)`;
   await tx`create schema if not exists wakaply_meta`;
   await tx`revoke all on schema wakaply_meta from public`;
   await tx`create table if not exists wakaply_meta.migrations(name text primary key,digest text not null,applied_at timestamptz not null default now())`;
   const directory=new URL('../db/migrations/',import.meta.url);
   for(const name of (await readdir(directory)).filter(name=>/^\d+_.*\.sql$/.test(name)).sort()){
    const text=await readFile(new URL(name,directory),'utf8');const digest=createHash('sha256').update(text).digest('hex');
    const [old]=await tx`select digest from wakaply_meta.migrations where name=${name}`;
    if(old){if(old.digest!==digest)throw Error(`Applied migration changed: ${name}`);continue;}
    await tx.unsafe(text).simple();
    await tx`insert into wakaply_meta.migrations(name,digest) values(${name},${digest})`;
    onApplied(name);
   }
   if(testAuth){
    // The standalone test-auth file has its own transaction delimiters. Run its body under the migration lock.
    const source=await readFile(new URL('../db/test-auth.sql',import.meta.url),'utf8');
    await tx.unsafe(source.trim().replace(/^BEGIN;\s*/i,'').replace(/\s*COMMIT;$/i,'')).simple();
   }
  });
 }finally{await conn.end({timeout:5});}
}