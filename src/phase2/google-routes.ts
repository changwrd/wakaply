import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {authMode,cookieFlags,exchangeGoogleCode,syncSupabaseProfile,sessionCookieOptions} from './auth';
import {beginGoogleOAuth,canonicalOAuthOrigin,finishGoogleOAuth,oauthCookieName,oauthDestination} from './google-oauth';
import {SESSION_COOKIE} from './session';
import type {Locale} from '@/i18n/locales';

const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
export function startGoogle(locale:Locale,from:'signup'|'signin',returnTo?:string){
 const origin=canonicalOAuthOrigin(process.env.WAKAPLY_ORIGIN);
 if(!origin)return new NextResponse(null,{status:503,headers});
 try{
  if(authMode()!=='supabase')return NextResponse.redirect(oauthDestination(origin,{locale,from,returnTo,state:'googleUnavailable'}),{status:303,headers});
  const flow=beginGoogleOAuth({origin,supabase:process.env.SUPABASE_URL!,landing:{locale,from,returnTo},key:process.env.WAKAPLY_SESSION_KEY!});
  const flags=cookieFlags();
  const response=NextResponse.redirect(flow.url,{status:303,headers});
  response.cookies.set(oauthCookieName(flags.secure),flow.cookie,{...flags,expires:flow.expires});
  return response;
 }catch{return NextResponse.redirect(oauthDestination(origin,{locale,from,state:'googleFailed'}),{status:303,headers});}
}
export async function googleCallback(request:Request){
 const origin=canonicalOAuthOrigin(process.env.WAKAPLY_ORIGIN);
 if(!origin)return new NextResponse(null,{status:503,headers});
 const incoming=await cookies(),flags=cookieFlags(),name=oauthCookieName(flags.secure);
 let enabled=false;try{enabled=authMode()==='supabase';}catch{}
 const outcome=await finishGoogleOAuth({enabled,origin,callback:new URL(request.url),cookie:incoming.get(name)?.value,
  preferredLocale:incoming.get('NEXT_LOCALE')?.value,key:process.env.WAKAPLY_SESSION_KEY??'',exchange:exchangeGoogleCode,sync:syncSupabaseProfile});
 const redirect=(result:typeof outcome)=>{
  const response=NextResponse.redirect(oauthDestination(origin,result),{status:303,headers});
  response.cookies.set(name,'',{...flags,maxAge:0});
  return response;
 };
 if(outcome.state!=='success')return redirect(outcome);
 try{
  // Created only after Supabase verifies the user and the RLS-bound profile sync succeeds.
  const session=sessionCookieOptions(outcome.session);
  const response=redirect(outcome);
  response.cookies.set(SESSION_COOKIE,session.value,session.options);
  response.cookies.set('NEXT_LOCALE',outcome.locale,{path:'/',sameSite:'lax',secure:flags.secure,maxAge:31536000});
  return response;
 }catch{return redirect({state:'googleFailed',locale:outcome.locale,from:'signin'});}
}
