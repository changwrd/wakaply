import createMiddleware from 'next-intl/middleware';
import {type NextRequest} from 'next/server';
import {routing} from './i18n/routing';
import {isLocale} from './i18n/locales';
import {authMode,renewSupabaseSession,sessionCookieOptions} from './phase2/auth';
import {openSession,SESSION_COOKIE,type SessionPayload} from './phase2/session';
import {shouldRefresh} from './phase2/session-renewal';
import {mfaDestination,workspaceDestination,workspaceReturnHeader} from './phase2/workspace-return';

const localized=createMiddleware(routing);
export async function proxy(request:NextRequest){
 // Only the proxy may supply a return path. Routes still verify identity and permissions on the server.
 request.headers.delete(workspaceReturnHeader);
 const segment=request.nextUrl.pathname.split('/')[1];
 const locale=isLocale(segment)?segment:routing.defaultLocale;
 const mfa=request.nextUrl.pathname===`/${locale}/account/mfa`||request.nextUrl.pathname==='/account/mfa';
 const back=mfa?(mfaDestination(request.nextUrl.searchParams.get('returnTo')??undefined,locale)??`/${locale}/workspace/profile`):
  workspaceDestination(request.nextUrl.pathname+request.nextUrl.search,locale);
 let renewed:SessionPayload|undefined;
 if(back&&request.method==='GET'){
  request.headers.set(workspaceReturnHeader,back);
  const prefetch=request.headers.has('next-router-prefetch')||[request.headers.get('purpose'),request.headers.get('sec-purpose')].some(x=>x?.includes('prefetch'));
  const cookie=request.cookies.get(SESSION_COOKIE)?.value;
  if(cookie&&!prefetch&&request.headers.get('sec-fetch-site')!=='cross-site'&&authMode()==='supabase'){
   const current=openSession(cookie,process.env.WAKAPLY_SESSION_KEY!);
   if(current&&shouldRefresh(current)){
    try{renewed=await renewSupabaseSession(current);}catch{/* existing access/failure is verified by the route; don't erase a concurrently rotated cookie */}
   }
  }
 }
 // next-intl forwards the request headers when it rewrites/continues the request.
 // Update the incoming cookie for this render AND persist the rotated value in the response.
 let fresh:ReturnType<typeof sessionCookieOptions>|undefined;
 if(renewed)try{fresh=sessionCookieOptions(renewed);}catch{/* store only a cookie within the existing size limit */}
 if(fresh)request.cookies.set(SESSION_COOKIE,fresh.value);
 const response=localized(request);
 if(back||/(^|\/)account\//.test(request.nextUrl.pathname))response.headers.set('Cache-Control','private, no-store');
 if(fresh)response.cookies.set(SESSION_COOKIE,fresh.value,fresh.options);
 return response;
}
export const config = {matcher:['/((?!api|auth/callback(?:/|$)|_next|_vercel|.*\\..*).*)']};
