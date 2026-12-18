import {join} from 'node:path';
import {isUuid} from './rules.ts';

export type Identity={id:string;email:string;aal:'aal1'|'aal2';providers?:('google'|'email'|'test')[]};
export type Row=Record<string,unknown>;
type Statement={append(value:Statement):Statement};
type SqlTag={ (strings:TemplateStringsArray,...values:unknown[]):Statement; empty():Statement; raw(text:string):Statement };
type Session={execute<T extends Row>(statement:Statement):Promise<T[]>};
type Database={transaction<T>(fn:(tx:Session)=>Promise<T>):Promise<T>};
export type Query=<T extends Row=Row>(statement:string,...parameters:unknown[])=>Promise<T[]>;
type Factory=(url:string,options:{max:number;prepare:boolean;idle_timeout:number;connect_timeout:number})=>unknown;
let database:{db:Database;sql:SqlTag}|undefined;

export function databaseConfigured(){return Boolean(process.env.WAKAPLY_DATABASE_URL);}
function connect(){
 if(database)return database;
 const url=process.env.WAKAPLY_DATABASE_URL;if(!url)throw new Error('Database unavailable');
 if(decodeURIComponent(new URL(url).username)!=='wakaply_runtime')throw new Error('Use the restricted Wakaply database role');
 // These are runtime dependencies; Phase 1 and unconfigured builds do not load a PostgreSQL driver.
 const nodeModule=process.getBuiltinModule('node:module') as typeof import('node:module')|undefined;
 if(!nodeModule)throw new Error('Node module loader unavailable');
 const load=nodeModule.createRequire(join(process.cwd(),'package.json'));
 const postgres=load('postgres') as Factory;
 const {drizzle}=load('drizzle-orm/postgres-js') as {drizzle:(client:unknown,options:{schema:unknown})=>Database};
 const {sql}=load('drizzle-orm') as {sql:SqlTag};
 const schema=load('./db/schema.cjs') as unknown;
 return database={db:drizzle(postgres(url,{max:8,prepare:false,idle_timeout:20,connect_timeout:5}),{schema}),sql};
}

export async function scoped<T>(identity:Identity|null,task:(q:Query)=>Promise<T>):Promise<T>{
 if(identity&&!isUuid(identity.id))throw new Error('Invalid authenticated identity');
 const {db,sql}=connect();
 return db.transaction(async tx=>{
  const [check]=await tx.execute<{safe:boolean}>(sql`select current_user='wakaply_runtime' and not p.rolsuper and not p.rolbypassrls and not p.rolcreaterole and not exists(
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='wakaply' and pg_has_role(current_user,c.relowner,'MEMBER')
  ) as safe from pg_roles p where p.rolname=current_user`);
  if(!check?.safe)throw new Error('Unsafe database role');
  await tx.execute(sql`select set_config('wakaply.actor',${identity?.id??''},true),set_config('wakaply.aal',${identity?.aal??''},true),set_config('statement_timeout','8000',true)`);
  const q:Query=async (text,...values)=>{
   const parts=text.split(/\$(\d+)/g), statement=sql.empty();
   for(let i=0;i<parts.length;i++)statement.append(i%2===0?sql.raw(parts[i]):sql`${values[Number(parts[i])-1]}`);
   return tx.execute(statement);
  };
  return task(q);
 });
}