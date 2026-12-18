import {createHash,createHmac} from 'node:crypto';
import {z} from 'zod';
import {isLocale,locales,type Locale} from '../i18n/locales.ts';
import {openSession,randomToken,seal,type SessionPayload} from './session.ts';
import {workspaceDestination} from './workspace-return.ts';

const path='/auth/callback';
const prefix='google-pkce:';
const life=10*60*1000;
const flowSchema=z.object({locale:z.enum(locales),from:z.enum(['signup','signin']),verifier:z.string().regex(/^[A-Za-z0-9_-]{43}$/),returnTo:z.string().max(1600).optional()});
type Flow=z.infer<typeof flowSchema>;
type Landing=Pick<Flow,'locale'|'from'|'returnTo'>;
type Outcome=(Landing & {state:'googleFailed'|'googleCancelled'|'googleUnavailable'})|{state:'success';locale:Locale;session:SessionPayload;returnTo?:string};
const authorizationCode=/^[A-Za-z0-9._~-]{16,512}$/;
const cancelledCodes=new Set(['access_denied','user_cancelled','oauth_cancelled']);
// A PKCE cookie must not be accepted as a session cookie, even if manually copied.
function flowKey(key:string){
 if(!/^[A-Za-z0-9_-]{43}$/.test(key))return null;
 return createHmac('sha256',Buffer.from(key,'base64url')).update('wakaply:google-pkce:v1').digest('base64url');
}

export function canonicalOAuthOrigin(value:string|undefined){
 if(!value)return null;
 try{
  const url=new URL(value);
  return url.origin===value&&(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))?value:null;
 }catch{return null;}
}
export function oauthCookieName(secure:boolean){return secure?'__Host-wakaply_google_pkce':'wakaply_google_pkce';}
export function beginGoogleOAuth({supabase,origin,landing,key,now=Date.now()}:{supabase:string;origin:string;landing:Landing;key:string;now?:number}){
 if(!canonicalOAuthOrigin(origin))throw Error('Invalid OAuth origin');
 const provider=new URL(supabase);
 if(provider.username||provider.password||!canonicalOAuthOrigin(provider.origin))throw Error('Invalid OAuth provider');
 const encryption=flowKey(key);if(!encryption)throw Error('Invalid OAuth session configuration');
 const verifier=randomToken(),expires=now+life;
 const flow=flowSchema.parse({...landing,returnTo:workspaceDestination(landing.returnTo,landing.locale),verifier});
 // Supabase handles state on the Google leg. Our callback is bound to the initiating browser
 // by this encrypted verifier; a code from another browser cannot satisfy its challenge.
 const cookie=seal({mode:'supabase',access:prefix+JSON.stringify(flow),until:expires,accessUntil:expires},encryption);
 const url=new URL('/auth/v1/authorize',provider.origin);
 url.searchParams.set('provider','google');
 url.searchParams.set('redirect_to',new URL(path,origin).href);
 url.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));
 url.searchParams.set('code_challenge_method','s256');
 return {url,cookie,expires:new Date(expires)};
}
export function readGoogleFlow(cookie:string|undefined,key:string,now=Date.now()):Flow|null{
 const encryption=flowKey(key);if(!encryption)return null;
 const data=openSession(cookie,encryption,now);
 if(data?.mode!=='supabase'||data.recovery||!data.access.startsWith(prefix)||data.accessUntil!==data.until||data.until>now+life)return null;
 try{return flowSchema.parse(JSON.parse(data.access.slice(prefix.length)));}catch{return null;}
}
export async function finishGoogleOAuth({enabled,origin,callback,cookie,key,preferredLocale,exchange,sync,now=Date.now()}
 :{enabled:boolean;origin:string;callback:URL;cookie?:string;key:string;preferredLocale?:string;
 exchange:(code:string,verifier:string)=>Promise<SessionPayload>;sync:(session:SessionPayload,locale:Locale)=>Promise<boolean>;now?:number}):Promise<Outcome>{
 const fallback:Landing={locale:preferredLocale&&isLocale(preferredLocale)?preferredLocale:'en',from:'signin'};
 if(!enabled)return {...fallback,state:'googleUnavailable'};
 const flow=readGoogleFlow(cookie,key,now);
 if(!flow||callback.origin!==origin||callback.pathname!==path)return {...fallback,state:'googleFailed'};
 const back=workspaceDestination(flow.returnTo,flow.locale);
 const landing:Landing={locale:flow.locale,from:flow.from,...(back?{returnTo:back}:{})};
 const query=callback.searchParams,codes=query.getAll('code'),errors=query.getAll('error'),details=query.getAll('error_code');
 if(errors.length||details.length||query.has('error_description')){
  const cancelled=codes.length===0&&errors.length<=1&&details.length<=1&&[...errors,...details].some(code=>cancelledCodes.has(code));
  return {...landing,state:cancelled?'googleCancelled':'googleFailed'};
 }
 if(codes.length!==1||!authorizationCode.test(codes[0]))return {...landing,state:'googleFailed'};
 try{
  // Authorization-code consumption and replay protection are enforced by Supabase's PKCE grant,
  // including simultaneous callbacks before the browser receives the cookie deletion.
  const session=await exchange(codes[0],flow.verifier);
  if(session.mode!=='supabase'||session.recovery||session.until<=now||session.accessUntil<=now||!await sync(session,flow.locale))return {...landing,state:'googleFailed'};
  return {state:'success',locale:flow.locale,session,...(back?{returnTo:back}:{})};
 }catch{return {...landing,state:'googleFailed'};}
}
export function oauthDestination(origin:string,outcome:Outcome){
 if(!canonicalOAuthOrigin(origin))throw Error('Invalid OAuth origin');
 const back=workspaceDestination(outcome.returnTo,outcome.locale);
 const url=new URL(outcome.state==='success'?back??`/${outcome.locale}/workspace`:`/${outcome.locale}/account/${outcome.from}`,origin);
 if(outcome.state!=='success'){url.searchParams.set('state',outcome.state);if(back)url.searchParams.set('returnTo',back);}
 return url;
}
