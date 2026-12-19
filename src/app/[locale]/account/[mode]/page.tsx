import {notFound,redirect} from 'next/navigation';
import Image from 'next/image';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {authMode,mfaView,identity,readSession,readTestMailPreview} from '@/phase2/auth';
import {textFor} from '@/phase2/copy';
import {Button,Field,FormMeta,ModeNote,Note,param,type Search} from '@/phase2/ui';
import {MfaCodeInput} from '@/phase2/mfa-code-input';
import {workspaceDestination,workspacePath,mfaDestination} from '@/phase2/workspace-return';
import {presentationText} from '@/insights/copy';
const modes=['signup','signin','recover','verify','reset','mfa','invite'] as const;
type Mode=typeof modes[number];
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
export default async function Page({params,searchParams}:{params:Promise<{locale:string;mode:string}>;searchParams:Promise<Search>}){
 const {locale,mode:value}=await params;if(!isLocale(locale)||!modes.some(v=>v===value))notFound();setRequestLocale(locale);
 const mode=value as Mode,t=textFor(locale),search=await searchParams,provider=authMode();
 const back=mode==='signin'?workspaceDestination(param(search,'returnTo'),locale):undefined;
 const returnField=back?<input type="hidden" name="returnTo" value={back}/>:null;
 const session=provider?await readSession():null;
 const current=session&&!session.recovery?await identity(mode==='invite'?locale:undefined).catch(()=>null):null;
 const token=param(search,'token_hash').trim()||param(search,'token').trim();const verifyType=['reset','recovery'].includes(param(search,'type'))?'reset':'verify';
 const testToken=provider==='test'&&param(search,'state')==='mailNotice'&&(mode==='signup'||mode==='recover')
  ?await readTestMailPreview(mode==='signup'?'verify':'reset'):'';
 const mfaBack=mfaDestination(param(search,'returnTo'),locale)??`/${locale}/workspace/profile`;
 const mfaPath=workspacePath(mfaBack,locale);
 const adminContext=mfaPath.startsWith('/workspace/admin');
 if(mode==='mfa'&&provider&&!current)redirect(`/${locale}/account/signin?${new URLSearchParams({returnTo:mfaBack})}`);
 if(current&&['signup','signin','recover'].includes(mode))redirect(back??`/${locale}/workspace`);
 const mfa=mode==='mfa'&&provider==='supabase'&&current?.aal==='aal1'?await mfaView(current.id).catch(()=>null):null;
 if(mode==='reset'&&provider&&!session?.recovery&&param(search,'state')===' ')redirect(`/${locale}/account/recover?state=expired`);
 const state=param(search,'state');
 const signedIn=Boolean(current);
 const verified=current?.aal==='aal2';
 const invalid=state==='mfaInvalid',expired=state==='mfaExpired',duplicate=state==='mfaDuplicate';
 const mfaError=!verified&&(invalid||expired||duplicate);
 const mfaMeta=<><FormMeta locale={locale} from="mfa"/><input type="hidden" name="returnTo" value={mfaBack}/></>;
 const number=new Intl.NumberFormat(locale);
 return <section className="wrap page-section phase-page phase-account auth-shell">
 <header className="auth-heading"><p className="kicker marker">{t('account')}</p><h1>{t(mode==='invite'?'accept':mode)}</h1>
 {mode==='mfa'&&<p>{t(adminContext?'mfaAdminContext':'mfaAccountContext')}</p>}
 {mode==='recover'&&<p>{t('recoveryContext')}</p>}</header><ModeNote locale={locale}/>
 {back&&state==='expired'?<p className="notice" role="alert">{presentationText(locale,'sessionExpired')}</p>:<Note locale={locale} state={state}/>}
 {(mode==='signup'||mode==='signin')&&<form action="/api/wakaply/google" method="post" className="google-auth">
  <FormMeta locale={locale} from={mode}/>{returnField}
  <button type="submit" className="google-auth-button" disabled={provider!=='supabase'} aria-describedby={provider==='supabase'?undefined:'google-auth-status'}>
   <Image src="/google-g.svg" width={18} height={18} alt="" unoptimized/>{t('google')}
  </button>
  {provider!=='supabase'&&<p id="google-auth-status" className="phase-hint">{t('googleUnavailable')}</p>}
 </form>}
 {provider&&mode==='mfa'&&<section className="auth-card">
  {provider!=='supabase'&&<p className="notice">{t('mfaTestUnavailable')}</p>}
  {provider==='supabase'&&current&&<>
   {mfaError&&<p id="mfa-error" className="notice" role="alert">{t(duplicate?'mfaDuplicate':invalid?'mfaInvalid':'mfaExpired')}</p>}
   {verified&&<><p className="auth-state success" role="status">{t('mfaSession')}</p>
    <Link className="button primary" href={mfaPath}>{t(adminContext?'mfaReturnAdmin':'profile')}</Link></>}
   {!verified&&!mfa&&<Note locale={locale} state="unavailable"/>}
   {mfa?.state==='enrolling'&&<>
    <h2>{t('mfaEnroll')}</h2>{mfa.qr&&<p className="auth-state enrollment">{t('mfaEnrollIntro')}</p>}
    {mfa.qr&&<Image className="mfa-qr" src={mfa.qr} alt={t('mfaQr')} width={180} height={180} unoptimized/>}
    <details className="manual-setup" open={!mfa.qr}><summary>{t('mfaManual')}</summary><p>{t('mfaSecret')}</p>
     <p><code dir="ltr">{mfa.secret}</code></p>
    </details>
   </>}
   {mfa?.state==='unconfigured'&&<>
    <p className="auth-state unconfigured">{t('mfaSetupIntro')}</p>
    <form action="/api/wakaply/mfa-enroll" method="post">{mfaMeta}<Button primary>{t('mfaEnroll')}</Button></form>
   </>}
   {mfa?.state==='pending'&&<p className="notice">{t('mfaPending')}</p>}
   {mfa?.state==='configured'&&<p className="auth-state verify">{t('mfaVerifyIntro')}</p>}
   {mfa&&mfa.choices.length>0&&
    <form action="/api/wakaply/mfa-verify" method="post" className="phase-form">{mfaMeta}
     {mfa.choices.length>1&&<Field name="factor" label={t('mfaDevice')} value={mfa.choices[0].handle}>
      {mfa.choices.map((factor,index)=><option key={factor.handle} value={factor.handle}>{factor.name||`${t('mfaDevice')} ${number.format(index+1)}`}</option>)}
     </Field>}
     {mfa.choices.length===1&&<><input type="hidden" name="factor" value={mfa.choices[0].handle}/>
      {mfa.choices[0].name&&<p className="phase-hint"><bdi>{mfa.choices[0].name}</bdi></p>}</>}
     <MfaCodeInput label={t('mfaCode')} invalid={invalid||expired} describedBy={invalid||expired?'mfa-error':undefined}/>
     <Button primary>{t('confirm')}</Button>
    </form>}
  </>}
 </section>}
 {provider&&mode==='invite'&&<p className="phase-hint">{t('inviteHint')}</p>}
 {mode!=='mfa'&&(mode!=='invite'||current)&&<form action={`/api/wakaply/${mode==='invite'?'invite-accept':mode}`} method="post" className="auth-card phase-form"><fieldset className="form-controls phase-form" disabled={!provider||(mode==='reset'&&!session?.recovery)}>
  <FormMeta locale={locale} from={mode}/>
  {returnField}
  {['signup','signin','recover'].includes(mode)&&<Field name="email" label={t('email')} max={254} type="email" autocomplete="email"/>}
  {['signup','signin','reset'].includes(mode)&&<><Field name="password" label={t('password')} type="password" max={128} minLength={mode==='signin'?undefined:12} autocomplete={mode==='signin'?'current-password':'new-password'}/>{mode!=='signin'&&<p className="phase-hint">{t('passwordHelp')}</p>}</>}
  {(mode==='verify'||mode==='invite')&&<><input name="token" type="hidden" value={token}/><input name="type" type="hidden" value={verifyType}/></>}
  <Button primary>{t(mode==='invite'?'accept':mode)}</Button>
 </fieldset></form>}
 {testToken&&<Link className="text-link" href={`/account/verify?type=${mode==='signup'?'verify':'reset'}&token=${encodeURIComponent(testToken)}`} prefetch={false}>{t('testLink')}</Link>}
 {mode==='signin'&&session?.refresh&&!session.recovery&&<form method="post" action="/api/wakaply/refresh"><FormMeta locale={locale} from="signin"/>{returnField}<Button>{t('refreshSession')}</Button></form>}
 <nav className="phase-nav" aria-label={t('account')}>
  {signedIn?<>
   <Link href="/workspace">{t('personal')}</Link><Link href="/workspace/profile">{t('profile')}</Link>
   <form method="post" action="/api/wakaply/signout"><FormMeta locale={locale} from="signin"/><Button>{t('signout')}</Button></form>
  </>:<>
   {mode!=='signin'&&<Link href="/account/signin">{t('signin')}</Link>}
   {mode!=='signup'&&<Link href="/account/signup">{t('signup')}</Link>}
   {mode!=='recover'&&<Link href="/account/recover">{t('recover')}</Link>}
  </>}
 </nav></section>;
}
