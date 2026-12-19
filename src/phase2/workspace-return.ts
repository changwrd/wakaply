import {isLocale,type Locale} from '../i18n/locales.ts';

import {hasDemoReport} from '../demo/fixtures.ts';

const paths=new Set(['/workspace','/workspace/profile','/workspace/requests','/workspace/requests/new','/workspace/saved','/workspace/admin','/workspace/admin/clusters','/workspace/admin/external',
 '/workspace/business','/workspace/business/missed-sales','/workspace/business/missed-sales/new','/workspace/business/requests',
 '/workspace/business/recurring','/workspace/business/members','/workspace/business/settings','/workspace/business/insights']);
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function workspaceDestination(raw:string|undefined,locale:Locale):string|undefined{
 if(!raw||raw.length>1600||!raw.startsWith('/')||raw.startsWith('//')||/[\\\u0000-\u001f\u007f#]/.test(raw))return;
 const [pathname,query]=raw.split(/\?(.*)/s),parts=pathname.split('/');
 const hasLocale=parts[1]&&isLocale(parts[1]);
 const path=hasLocale?'/'+parts.slice(2).join('/'):pathname;
 if((hasLocale&&parts[1]!==locale)||!paths.has(path))return;
 const safe=new URLSearchParams();
 for(const [key,value] of new URLSearchParams(query)){
  if(safe.has(key))continue;
  if((key==='org'&&path.startsWith('/workspace/business'))||
   (['pair','sale'].includes(key)&&path==='/workspace/business/insights')||
   (key==='edit'&&path.endsWith('/new'))){if(id.test(value))safe.set(key,value);}
  if(key==='view'&&path==='/workspace/business/insights'&&['overview','confirmed','suggested','dismissed','consent','history'].includes(value))safe.set(key,value);
  if(key==='back'&&path==='/workspace/business/missed-sales/new'&&value==='insights')safe.set(key,value);
  if(path==='/workspace/admin/clusters'&&((key==='country'&&/^[A-Z]{2}$/.test(value))||
    (key==='period'&&/^\d{4}-(01|04|07|10)-01$/.test(value))))safe.set(key,value);
 }
 return `/${locale}${path}${safe.size?'?'+safe:''}`;
}
export const workspacePath=(destination:string,locale:Locale)=>destination.slice(locale.length+1);
// Bookmark sign-in may resume a read-only report; do not expand the MFA allowlist.
export function reportDestination(raw:string|undefined,locale:Locale){
 if(!raw||raw.length>96)return;
 const prefix=`/${locale}/`;
 const path=raw.startsWith(prefix)?raw.slice(prefix.length-1):raw;
 const parts=path.split('/');
 if(parts[0]!==''||parts[1]!=='discover')return;
 if((parts.length===3&&hasDemoReport(parts[2]))||
    (parts.length===4&&parts[2]==='public'&&parts[3].length===36&&id.test(parts[3])))return `/${locale}${path}`;
}
export const signInDestination=(raw:string|undefined,locale:Locale)=>workspaceDestination(raw,locale)??reportDestination(raw,locale);
export const workspaceReturnHeader='x-wakaply-workspace-return';
export function mfaDestination(raw:string|undefined,locale:Locale){
 const path=workspaceDestination(raw,locale);
 return path&&/^\/workspace\/(?:profile|admin(?:\/(?:clusters|external))?)(?:\?|$)/.test(workspacePath(path,locale))?path:undefined;
}
export function mfaLink(destination:string){return `/account/mfa?${new URLSearchParams({returnTo:destination})}`;}
