import {connection} from 'next/server';
import {redirect} from 'next/navigation';
import {cookies,headers} from 'next/headers';
import {authMode,identity} from './auth';
import {scoped,databaseConfigured} from './db';
import {isUuid} from './rules';
import type {Locale} from '@/i18n/locales';
import {workspaceDestination,workspaceReturnHeader} from './workspace-return';
import {SESSION_COOKIE} from './session';
export type Published={id:string;description:string;kind:'product'|'item'|'service'|'problem';category:'food'|'mobility'|'home'|'work'|'other';country:string;location:string;
 quantity:string|null;budget:string|null;currency:string;budget_unit:'total'|'unit'|'hour'|'day';original_language:string;published_at:Date|string};
export async function publicFeed(filters:{id?:string;q?:string;country?:string;category?:string;kind?:string;order?:string}={}){
 if(!databaseConfigured())return {rows:[] as Published[],failed:false};
 await connection();
 if(filters.id&&!isUuid(filters.id))return {rows:[],failed:false};
 try{
  const rows=await scoped(null,q=>q<Published>('select * from wakaply.public_signals($1::uuid,$2,$3,$4,$5,$6)',filters.id??null,(filters.q??'').slice(0,100),filters.country??'',filters.category??'',filters.kind??'',filters.order??'newest'));
  return {rows,failed:false};
 }catch{return {rows:[],failed:true};}
}
export async function protectedIdentity(locale:Locale){
 if(!authMode())return null;
 const user=await identity(locale);
 if(!user){
  const back=workspaceDestination((await headers()).get(workspaceReturnHeader)??undefined,locale);
  const params=new URLSearchParams(back?{returnTo:back}:{});
  if((await cookies()).has(SESSION_COOKIE))params.set('state','expired');
  redirect(`/${locale}/account/signin${params.size?`?${params}`:''}`);
 }
 return user;
}
