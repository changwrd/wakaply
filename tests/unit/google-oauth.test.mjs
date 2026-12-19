import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {beginGoogleOAuth,canonicalOAuthOrigin,finishGoogleOAuth,oauthCookieName,oauthDestination,readGoogleFlow} from '../../src/phase2/google-oauth.ts';
import {openSession,randomToken,seal} from '../../src/phase2/session.ts';
import {locales} from '../../src/i18n/locales.ts';
import {textFor} from '../../src/phase2/copy.ts';
import {signInDestination,mfaDestination} from '../../src/phase2/workspace-return.ts';

const origin='http://localhost:3001',supabase='https://example.supabase.co',now=24000;
const key=randomToken(),code='example-authorization-code',session={mode:'supabase',access:'example-user-token',refresh:'example-refresh-token',until:now+40000,accessUntil:now+20000};
const landing={locale:'ja',from:'signup'};
const create=(override={})=>beginGoogleOAuth({origin,supabase,key,now,landing,...override});
const callback=(query='')=>new URL(`/auth/callback${query}`,origin);
const never=()=>{throw new Error('Should not be called');};
const finish=(overrides={})=>finishGoogleOAuth({enabled:true,origin,callback:callback(`?code=${code}`),cookie:create().cookie,key,now,exchange:never,sync:never,...overrides});

test('bookmark sign-in resumes a localized report without expanding MFA or accepting arbitrary paths',()=>{
 const report='/ja/discover/shared-cold-storage';
 assert.equal(signInDestination(report,'ja'),report);
 assert.equal(signInDestination('/discover/public/00000000-0000-4000-8000-000000000001','ja'),'/ja/discover/public/00000000-0000-4000-8000-000000000001');
 assert.equal(mfaDestination(report,'ja'),undefined);
 for(const path of ['//example.invalid','/en/discover/shared-cold-storage','/discover/%2e%2e','/discover/unknown',
  '/discover/shared-cold-storage?redirect=elsewhere','/discover/shared-cold-storage#fragment','/discover/shared-cold-storage\n']){
  assert.equal(signInDestination(path,'ja'),undefined);
 }
 const flow=readGoogleFlow(create({landing:{locale:'ja',from:'signin',returnTo:report}}).cookie,key,now);
 assert.equal(flow.returnTo,report);
 assert.equal(oauthDestination(origin,{state:'success',locale:'ja',returnTo:report,session}).pathname,report);
});

test('Google start uses the exact callback and an S256 challenge, never the verifier in the URL',()=>{
 const first=create(),second=create();const flow=readGoogleFlow(first.cookie,key,now);
 assert.equal(first.url.origin,supabase);assert.equal(first.url.pathname,'/auth/v1/authorize');
 assert.equal(first.url.searchParams.get('provider'),'google');assert.equal(first.url.searchParams.get('redirect_to'),`${origin}/auth/callback`);
 assert.equal(first.url.searchParams.get('code_challenge_method'),'s256');
 assert.equal(first.url.searchParams.get('code_challenge'),createHash('sha256').update(flow.verifier).digest('base64url'));
 assert.ok(!first.url.searchParams.has('code_verifier'));assert.ok(!first.url.href.includes(flow.verifier));
 assert.notEqual(first.url.searchParams.get('code_challenge'),second.url.searchParams.get('code_challenge'));
 assert.equal(oauthCookieName(true),'__Host-wakaply_google_pkce');
 assert.throws(()=>create({supabase:'https://user:secret@example.supabase.co'}),/Invalid OAuth provider/);
});

test('expired, tampered and unrelated cookies cannot authorize OAuth',()=>{
 const {cookie,expires}=create();
 const [iv,tag,body]=cookie.split('.');const altered=`${iv}.${tag}.${body[0]==='A'?'B':'A'}${body.slice(1)}`;
 assert.equal(readGoogleFlow(altered,key,now),null);
 assert.equal(readGoogleFlow(cookie,randomToken(),now),null);
 assert.equal(readGoogleFlow(cookie,key,expires.getTime()),null);
 assert.equal(readGoogleFlow(seal(session,key),key,now),null);
 assert.equal(openSession(cookie,key,now),null);
});

test('callbacks reject missing binding, bad codes, foreign origins, conflicting parameters and test mode',async()=>{
 let exchanges=0;const exchange=async()=>{exchanges++;return session;};
 for(const overrides of [
  {cookie:undefined},{cookie:'invalid'}, {enabled:false},
  {callback:callback()},{callback:callback('?code=short')},
  {callback:callback(`?code=${code}&code=${code}`)},
  {callback:callback(`?code=${code}&error=access_denied`)},
  {callback:new URL(`https://foreign.example/auth/callback?code=${code}`)},
  {callback:new URL(`/auth/other?code=${code}`,origin)},
 ]){
  const outcome=await finish({...overrides,exchange});
  assert.equal(outcome.state,overrides.enabled===false?'googleUnavailable':'googleFailed');
 }
 assert.equal(exchanges,0);
});

test('cancellation is localized and arbitrary callback data cannot redirect off-site or be reflected',async()=>{
 const outcome=await finish({callback:callback('?error=access_denied&error_description=private-text&next=https://foreign.example&locale=en')});
 assert.deepEqual(outcome,{locale:'ja',from:'signup',state:'googleCancelled'});
 assert.equal(oauthDestination(origin,outcome).href,`${origin}/ja/account/signup?state=googleCancelled`);
 assert.equal((await finish({cookie:undefined,preferredLocale:'//evil.example'})).locale,'en');
 for(const unsafe of ['https://example.com/path','https://example.com/?a=b','https://person@example.com','http://foreign.example','javascript:invalid'])assert.equal(canonicalOAuthOrigin(unsafe),null);
});

test('callback requires a verified profile, preserves locale and drops externally supplied destinations',async()=>{
 const {cookie}=create();
 const flow=readGoogleFlow(cookie,key,now);let received;
 const outcome=await finish({cookie,callback:callback(`?code=${code}&next=https://foreign.example&locale=ar`),exchange:async (value,verifier)=>{
  assert.equal(value,code);assert.equal(verifier,flow.verifier);return session;
 },sync:async (value,locale)=>{received={value,locale};return true;}});
 assert.deepEqual(received,{value:session,locale:'ja'});assert.deepEqual(outcome,{state:'success',locale:'ja',session});
 assert.equal(oauthDestination(origin,outcome).href,`${origin}/ja/workspace`);
 assert.deepEqual(openSession(seal(outcome.session,key),key,now),session);
 assert.equal((await finish({exchange:async()=>session,sync:async()=>false})).state,'googleFailed');
 assert.equal((await finish({exchange:async()=>({...session,recovery:true})})).state,'googleFailed');
 assert.equal((await finish({exchange:async()=>({...session,accessUntil:now})})).state,'googleFailed');
});

test('without the consumed browser binding there is no exchange; Supabase replay rejection creates no session',async()=>{
 let count=0;const {cookie}=create();
 // Simulate Supabase's single-use grant; this is not a live Google test.
 const exchange=async()=>{if(++count>1)throw Error('grant already used');return session;};
 const sync=async()=>true;
 assert.equal((await finish({cookie,exchange,sync})).state,'success');
 assert.equal((await finish({cookie:undefined,exchange,sync})).state,'googleFailed');assert.equal(count,1);
 assert.equal((await finish({cookie,exchange,sync})).state,'googleFailed');assert.equal(count,2);
});

test('Google labels and outcomes are available for all nine locales',()=>{
 for(const locale of locales){
  const t=textFor(locale);for(const key of ['google','googleUnavailable','googleCancelled','googleFailed'])assert.ok(t(key)?.trim());
  assert.equal(readGoogleFlow(create({landing:{locale,from:'signin'}}).cookie,key,now).locale,locale);
 }
});
test('Google sign-in returns to the localized workspace target sealed into the PKCE flow only',async()=>{
 const id='12345678-1234-1234-1234-1234567890ab';
 const wanted=`/ja/workspace/business/insights?org=${id}&view=history`;
 const {cookie}=create({landing:{locale:'ja',from:'signin',returnTo:wanted}});
 const response=await finish({cookie,callback:callback(`?code=${code}&returnTo=https://evil.invalid/`),exchange:async()=>session,sync:async()=>true});
 assert.equal(oauthDestination(origin,response).href,origin+wanted);
 const rejected=create({landing:{locale:'ja',from:'signin',returnTo:'//evil.invalid'}});
 const backup=await finish({cookie:rejected.cookie,exchange:async()=>session,sync:async()=>true});
 assert.equal(oauthDestination(origin,backup).href,`${origin}/ja/workspace`);
});
