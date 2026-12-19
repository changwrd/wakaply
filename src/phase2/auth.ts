import {cookies} from 'next/headers';
import {z} from 'zod';
import type {NextResponse} from 'next/server';
import {openTestMail,sealTestMail,testMailCookie,type TestMailPurpose} from './test-mail';
import {scoped,type Identity,databaseConfigured} from './db';
import {digest,isUuid} from './rules';
import {SESSION_COOKIE,seal,openSession,randomToken,hashPassword,matchPassword,type SessionPayload} from './session';
import type {Locale} from '@/i18n/locales';
import {rotateOnce,shouldRefresh} from './session-renewal';
import {mfaSetupCookie,setupShape,factorHandle,safeFactorName,packEnrollmentQr,enrollmentQrSource} from './mfa-state';

export function authMode():SessionPayload['mode']|null{
 if(!databaseConfigured()||!process.env.WAKAPLY_ORIGIN||!(/^[A-Za-z0-9_-]{43}$/).test(process.env.WAKAPLY_SESSION_KEY??''))return null;
 if(process.env.WAKAPLY_AUTH_MODE==='supabase'&&process.env.SUPABASE_URL&&process.env.SUPABASE_PUBLISHABLE_KEY){
  const key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!key.startsWith('sb_publishable_')){
   try{if(JSON.parse(Buffer.from(key.split('.')[1]??'','base64url').toString('utf8')).role!=='anon')return null;}catch{return null;}
  }
  const u=new URL(process.env.SUPABASE_URL);
  if(u.protocol==='https:'||(['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&u.protocol==='http:'))return 'supabase';
 }
 if(process.env.NODE_ENV!=='production'&&process.env.WAKAPLY_AUTH_MODE==='test'){
  const db=new URL(process.env.WAKAPLY_DATABASE_URL!), app=new URL(process.env.WAKAPLY_ORIGIN);
  if(['localhost','127.0.0.1','[::1]'].includes(db.hostname)&&['localhost','127.0.0.1','[::1]'].includes(app.hostname)&&['/wakaply_dev','/wakaply_test'].includes(db.pathname))return 'test';
 }
 return null;
}
const duration=7*24*60*60*1000;
const origin=()=>new URL(process.env.WAKAPLY_ORIGIN!).origin;
export const cookieFlags=()=>({path:'/',httpOnly:true,secure:process.env.NODE_ENV==='production'||origin().startsWith('https:'),sameSite:'lax' as const});
export async function readSession(){
 const mode=authMode();if(!mode)return null;
 const raw=(await cookies()).get(SESSION_COOKIE)?.value;
 const data=openSession(raw,process.env.WAKAPLY_SESSION_KEY!);
 return data?.mode===mode?data:null;
}
export function sessionCookieOptions(data:SessionPayload){
 const value=seal(data,process.env.WAKAPLY_SESSION_KEY!);if(value.length>3800)throw new Error('Session too large');
 return {value,options:{...cookieFlags(),expires:new Date(data.until)}};
}
export async function writeSession(data:SessionPayload){
 const {value,options}=sessionCookieOptions(data);
 (await cookies()).set(SESSION_COOKIE,value,options);
}
export async function flashWrite(value:string){
 const mode=authMode();if(!mode)return;
 const until=Date.now()+120_000;
 const encoded=seal({mode,access:value,until,accessUntil:until},process.env.WAKAPLY_SESSION_KEY!);
 (await cookies()).set('wakaply_flash',encoded,{...cookieFlags(),expires:new Date(until)});
}
export async function flashRead(prefix:string){
 const mode=authMode();if(!mode)return '';
 const data=openSession((await cookies()).get('wakaply_flash')?.value,process.env.WAKAPLY_SESSION_KEY!);
 return data?.mode===mode&&data.access.startsWith(prefix+':')?data.access.slice(prefix.length+1):'';
}
function testMailEnabled(){return authMode()==='test'&&process.env.WAKAPLY_TEST_MAIL==='on';}
type MailEvent='issued'|'issued_preview_off'|'duplicate'|'no_eligible_account'|'preview_written'|'preview_cleared'|'preview_missing'|'preview_unusable'|'preview_visible';
function mailDiagnostic(purpose:TestMailPurpose,event:MailEvent){
 if(process.env.NODE_ENV==='development'&&process.env.WAKAPLY_TEST_AUTH_DEBUG==='on'&&authMode()==='test'){
  console.info(`[wakaply:test-auth] ${purpose}: ${event}`);
 }
}
export function clearTestMailPreview(response:NextResponse,purpose:TestMailPurpose){
 response.cookies.set(testMailCookie[purpose],'',{...cookieFlags(),maxAge:0});
 mailDiagnostic(purpose,'preview_cleared');
 return response;
}
export function writeTestMailPreview(response:NextResponse,purpose:TestMailPurpose,token:string){
 if(authMode()!=='test')return response;
 if(!token||!testMailEnabled())return clearTestMailPreview(response,purpose);
 const sealed=sealTestMail(purpose,token,process.env.WAKAPLY_SESSION_KEY!);
 response.cookies.set(testMailCookie[purpose],sealed.value,{...cookieFlags(),expires:sealed.expires});
 mailDiagnostic(purpose,'preview_written');
 return response;
}
export async function readTestMailPreview(purpose:TestMailPurpose){
 if(!testMailEnabled())return '';
 const value=(await cookies()).get(testMailCookie[purpose])?.value;
 const token=openTestMail(purpose,value,process.env.WAKAPLY_SESSION_KEY!);
 mailDiagnostic(purpose,token?'preview_visible':value?'preview_unusable':'preview_missing');
 return token;
}
async function supabase(path:string,method:string='GET',body?:unknown,token?:string){
 const base=new URL(process.env.SUPABASE_URL!);
 const key=process.env.SUPABASE_PUBLISHABLE_KEY!;
 const headers:Record<string,string>={apikey:key,'content-type':'application/json'};
 if(token)headers.authorization=`Bearer ${token}`;
 const response=await fetch(new URL('/auth/v1/'+path,base),{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(10000),redirect:'error'});
 if(response.status===429&&path.startsWith('factors'))throw new AuthFault('rateLimited');
 if(!response.ok&&path.startsWith('factors')&&[400,409,422].includes(response.status)){
  const detail=await response.json().catch(()=>null) as {error?:string;error_code?:string;msg?:string}|null;
  const code=detail?.error_code??detail?.error??response.headers.get('x-sb-error-code');
  if(code==='mfa_verification_failed')throw new AuthFault('mfaInvalid');
  if(code==='mfa_challenge_expired')throw new AuthFault('mfaExpired');
  if(code==='mfa_factor_name_conflict')throw new AuthFault('mfaDuplicate');
 }
 if(!response.ok)throw new AuthFault('authFailed');
 return response.status===204?null:response.json().catch(()=>null);
}
export class AuthFault extends Error{constructor(public code:'authFailed'|'verificationNeeded'|'expired'|'unavailable'|'rateLimited'|'forbidden'|'mfaInvalid'|'mfaExpired'|'mfaDuplicate'){super(code);}}
const sessionResponse=z.object({access_token:z.string().min(1),refresh_token:z.string().min(1),expires_in:z.number().positive()});
function supaSession(raw:unknown,recovery=false,originalUntil=Date.now()+duration):SessionPayload{
 const s=sessionResponse.parse(raw);
 return {mode:'supabase',access:s.access_token,refresh:s.refresh_token,accessUntil:Date.now()+s.expires_in*1000,until:Math.min(originalUntil,recovery?Date.now()+15*60_000:originalUntil),recovery};
}
const userShape=z.object({id:z.string().refine(isUuid),email:z.email(),email_confirmed_at:z.string().nullish(),identities:z.unknown().optional(),factors:z.array(z.object({id:z.string().refine(isUuid),factor_type:z.string(),status:z.string(),friendly_name:z.string().nullish()})).optional()});
type TestUser={id:string;email:string;password_hash:string;verified:boolean;version:number};
function testSession(user:TestUser,recovery=false):SessionPayload{
 const until=Date.now()+(recovery?15:60)*60_000;
 return {mode:'test',access:`${user.id}:${user.version}`,accessUntil:until,until,recovery};
}
async function testUser(data:SessionPayload){
 const [id,version]=data.access.split(':');if(!isUuid(id))return null;
 const [user]=await scoped(null,q=>q<TestUser>('select * from wakaply_test_auth.accounts where id=$1::uuid',id));
 return user?.verified&&String(user.version)===version?user:null;
}
export async function identity(locale?:Locale):Promise<Identity|null>{
 const s=await readSession();if(!s||s.recovery||s.accessUntil<=Date.now())return null;
 let user:Identity;
 if(s.mode==='test'){
  const account=await testUser(s);if(!account)return null;
  user={id:account.id,email:account.email,aal:'aal1',providers:['test']};
 }else{
  const account=await supabaseIdentity(s.access);if(!account)return null;
  user=account;
 }
 if(locale)await syncProfile(user,locale);
 return user;
}
async function supabaseIdentity(access:string):Promise<Identity|null>{
 try{
  const account=userShape.parse(await supabase('user','GET',undefined,access));if(!account.email_confirmed_at)return null;
  // Supabase /user validates the exact access token before its AAL claim can affect authorization.
  const claims=JSON.parse(Buffer.from(access.split('.')[1]??'','base64url').toString('utf8'));
  if(claims.sub!==account.id)return null;
  const providers=new Set<'google'|'email'>();
  const known=z.object({provider:z.enum(['google','email'])});
  if(Array.isArray(account.identities))for(const value of account.identities){
   const identity=known.safeParse(value);if(identity.success)providers.add(identity.data.provider);
  }
  return {id:account.id,email:account.email,aal:claims.aal==='aal2'?'aal2':'aal1',providers:[...providers]};
 }catch{return null;}
}
const syncProfile=(user:Identity,locale:Locale)=>scoped(user,q=>q('select wakaply.sync_profile($1,$2)',user.email,locale));
export async function exchangeGoogleCode(code:string,verifier:string){
 if(authMode()!=='supabase')throw new AuthFault('unavailable');
 return supaSession(await supabase('token?grant_type=pkce','POST',{auth_code:code,code_verifier:verifier}));
}
export async function syncSupabaseProfile(session:SessionPayload,locale:Locale){
 if(session.mode!=='supabase'||session.recovery)return false;
 const account=await supabaseIdentity(session.access);if(!account)return false;
 await syncProfile(account,locale);
 return true;
}
async function testMail(address:string,purpose:TestMailPurpose,newPassword?:string){
 const token=randomToken();const secret=newPassword?hashPassword(newPassword):null;
 return scoped(null,async q=>{
  if(secret){
   const inserted=await q('insert into wakaply_test_auth.accounts(email,password_hash) values ($1,$2) on conflict(email) do nothing returning id',address,secret);
   if(!inserted.length){mailDiagnostic(purpose,'duplicate');return '';}
  }
  const inserted=await q('insert into wakaply_test_auth.tokens(digest,account_id,purpose) select $1,id,$2 from wakaply_test_auth.accounts where email=$3 and verified=$4 returning digest',digest(token),purpose,address,purpose==='reset');
  if(!inserted.length){mailDiagnostic(purpose,'no_eligible_account');return '';}
  const enabled=testMailEnabled();mailDiagnostic(purpose,enabled?'issued':'issued_preview_off');
  return enabled?token:'';
 });
}
export async function signup(address:string,password:string,locale:Locale){
 if(authMode()==='test')return testMail(address,'verify',password);
 await supabase('signup?redirect_to='+encodeURIComponent(`${origin()}/${locale}/account/verify`),'POST',{email:address,password});return '';
}
export async function recover(address:string,locale:Locale){
 if(authMode()==='test')return testMail(address,'reset');
 try{await supabase('recover?redirect_to='+encodeURIComponent(`${origin()}/${locale}/account/verify`),'POST',{email:address});}catch(e){if(!(e instanceof AuthFault))throw e;}
 return '';
}
export async function signin(address:string,password:string){
 if(authMode()==='test'){
  const [user]=await scoped(null,q=>q<TestUser>('select * from wakaply_test_auth.accounts where email=$1',address));
  const dummy='00000000000000000000000000000000:'+ '00'.repeat(64);
  if(!matchPassword(password,user?.password_hash??dummy)||!user)throw new AuthFault('authFailed');
  if(!user.verified)throw new AuthFault('verificationNeeded');
  await writeSession(testSession(user));return;
 }
 await writeSession(supaSession(await supabase('token?grant_type=password','POST',{email:address,password})));
}
export async function verifyToken(token:string,type:'verify'|'reset'){
 if(authMode()==='test'){
  const account=await scoped(null,async q=>{
   const [entry]=await q<{account_id:string}>('delete from wakaply_test_auth.tokens where digest=$1 and purpose=$2 and expires_at>now() returning account_id',digest(token),type);
   if(!entry)throw new AuthFault('expired');
   const [account]=type==='verify'?await q<TestUser>('update wakaply_test_auth.accounts set verified=true where id=$1::uuid returning *',entry.account_id)
    :await q<TestUser>('select * from wakaply_test_auth.accounts where id=$1::uuid and verified',entry.account_id);
   return account;
  });
  if(!account)throw new AuthFault('expired');await writeSession(testSession(account,type==='reset'));return;
 }
 await writeSession(supaSession(await supabase('verify','POST',{token_hash:token,type:type==='reset'?'recovery':'email'}),type==='reset'));
}
export async function resetPassword(password:string){
 const session=await readSession();if(!session?.recovery||session.accessUntil<=Date.now())throw new AuthFault('expired');
 if(session.mode==='test'){
  const user=await testUser(session);if(!user)throw new AuthFault('expired');
  const hash=hashPassword(password);
  const [updated]=await scoped(null,q=>q('update wakaply_test_auth.accounts set password_hash=$1,version=version+1 where id=$2::uuid and version=$3 returning id',hash,user.id,user.version));
  if(!updated)throw new AuthFault('expired');
 }else{
  await supabase('user','PUT',{password},session.access);
  try{await supabase('logout?scope=global','POST',undefined,session.access);}catch{} // The local recovery cookie is invalidated below even if remote revocation fails.
 }
 (await cookies()).delete(SESSION_COOKIE);
}
export async function refresh(){
 const s=await readSession();if(s?.mode!=='supabase'||!s.refresh||s.recovery)throw new AuthFault('expired');
 await writeSession(await renewSupabaseSession(s));
}
export function renewSupabaseSession(s:SessionPayload){
 return rotateOnce(s,async token=>supaSession(await supabase('token?grant_type=refresh_token','POST',{refresh_token:token}),false,s.until));
}
export async function renewMutationSession(){
 const s=await readSession();
 if(s&&shouldRefresh(s))try{await writeSession(await renewSupabaseSession(s));}catch{/* expired access still fails identity verification */}
}
export async function signout(){
 const s=await readSession();
 try{
  if(s?.mode==='supabase')await supabase('logout?scope=local','POST',undefined,s.access);
  if(s?.mode==='test'){
   const user=await testUser(s);if(user)await scoped(null,q=>q('update wakaply_test_auth.accounts set version=version+1 where id=$1::uuid',user.id));
  }
 }finally{(await cookies()).delete(SESSION_COOKIE);(await cookies()).delete('wakaply_flash');(await cookies()).delete(mfaSetupCookie);}
}
async function mfaAccount(){
 const s=await readSession();if(s?.mode!=='supabase'||s.accessUntil<=Date.now()||s.recovery)throw new AuthFault('expired');
 const account=userShape.parse(await supabase('user','GET',undefined,s.access));
 const claims=JSON.parse(Buffer.from(s.access.split('.')[1]??'','base64url').toString('utf8'));
 if(claims?.sub!==account.id||!account.email_confirmed_at)throw new AuthFault('forbidden');
 return {s,account,factors:account.factors?.filter(f=>f.factor_type==='totp')??[]};
}
async function pendingMfa(actor:string){
 const sealed=openSession((await cookies()).get(mfaSetupCookie)?.value,process.env.WAKAPLY_SESSION_KEY!);
 if(sealed?.mode!=='supabase')return;
 try{const result=setupShape.parse(JSON.parse(sealed.access));return result.actor===actor?result:undefined;}catch{return;}
}
export async function mfaView(actor:string){
 const {account,factors}=await mfaAccount();
 if(account.id!==actor)throw new AuthFault('forbidden');
 const token=(id:string)=>factorHandle(process.env.WAKAPLY_SESSION_KEY!,actor,id);
 const verified=factors.filter(f=>f.status==='verified');
 if(verified.length)return {state:'configured' as const,choices:verified.map(f=>({handle:token(f.id),name:safeFactorName(f.friendly_name)}))};
 const pending=factors.filter(f=>f.status==='unverified'),setup=await pendingMfa(actor);
 if(setup&&pending.some(f=>f.id===setup.id))return {state:'enrolling' as const,
  choices:[{handle:token(setup.id),name:null}],secret:setup.secret,qr:enrollmentQrSource(setup.qr)};
 if(factors.length)return {state:'pending' as const,choices:pending.map(f=>({handle:token(f.id),name:safeFactorName(f.friendly_name)}))};
 return {state:'unconfigured' as const,choices:[]};
}
const enrollingActors=new Set<string>();
export async function enrollMfa(){
 const {s,account,factors}=await mfaAccount();
 if(factors.length||enrollingActors.has(account.id))throw new AuthFault('mfaDuplicate');
 enrollingActors.add(account.id);
 try{
  // The stable friendly name also lets the provider reject a cross-process race.
  const data=z.object({id:z.uuid(),totp:z.object({secret:setupShape.shape.secret,qr_code:z.string().nullish()})})
   .parse(await supabase('factors','POST',{factor_type:'totp',friendly_name:'Wakaply'},s.access));
  const until=Math.min(Date.now()+5*60_000,s.until);
  const access=JSON.stringify({actor:account.id,id:data.id,secret:data.totp.secret,qr:packEnrollmentQr(data.totp.qr_code)});
  (await cookies()).set(mfaSetupCookie,seal({access,mode:'supabase',until,accessUntil:until},process.env.WAKAPLY_SESSION_KEY!),
   {...cookieFlags(),expires:new Date(until)});
 }finally{enrollingActors.delete(account.id);}
}
export async function verifyMfa(handle:string,code:string){
 const {s,account,factors}=await mfaAccount();
 const verified=factors.filter(f=>f.status==='verified');
 const allowed=verified.length?verified:factors.filter(f=>f.status==='unverified');
 const factor=allowed.find(f=>factorHandle(process.env.WAKAPLY_SESSION_KEY!,account.id,f.id)===handle)?.id;
 if(!factor)throw new AuthFault('forbidden');
 const {id}=z.object({id:z.string().refine(isUuid)}).parse(await supabase(`factors/${factor}/challenge`,'POST',{},s.access));
 const next=supaSession(await supabase(`factors/${factor}/verify`,'POST',{challenge_id:id,code},s.access),false,s.until);
 const verifiedIdentity=await supabaseIdentity(next.access);
 if(verifiedIdentity?.id!==account.id||verifiedIdentity.aal!=='aal2')throw new AuthFault('unavailable');
 await writeSession(next);
 (await cookies()).delete(mfaSetupCookie);
}
