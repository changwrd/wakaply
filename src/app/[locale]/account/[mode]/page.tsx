import {notFound,redirect} from 'next/navigation';
import Image from 'next/image';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {authMode,factors,flashRead,identity,readSession,readTestMailPreview} from '@/phase2/auth';
import {textFor} from '@/phase2/copy';
import {Button,Field,FormMeta,ModeNote,Note,param,type Search} from '@/phase2/ui';
import {workspaceDestination} from '@/phase2/workspace-return';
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
 const current=mode==='mfa'||mode==='invite'?await identity(locale).catch(()=>null):null;
 const token=param(search,'token_hash').trim()||param(search,'token').trim();const verifyType=['reset','recovery'].includes(param(search,'type'))?'reset':'verify';
 const testToken=provider==='test'&&param(search,'state')==='mailNotice'&&(mode==='signup'||mode==='recover')
  ?await readTestMailPreview(mode==='signup'?'verify':'reset'):'';
 const fromProfile=param(search,'from')==='profile';
 const mfaSetup=mode==='mfa'&&current?await flashRead('mfa'):'';const [newFactor,secret]=mfaSetup.split(':');
 const available=mode==='mfa'&&current?await factors():[];
 const factorIds=[...new Set([newFactor,...available.map(f=>f.id)].filter(Boolean))];
 if(mode==='reset'&&provider&&!session?.recovery&&param(search,'state')===' ')redirect(`/${locale}/account/recover?state=expired`);
 return <section className="wrap page-section phase-page phase-account"><p className="kicker marker">{t('account')}</p><h1>{t(mode==='invite'?'accept':mode)}</h1><ModeNote locale={locale}/>
 {back&&param(search,'state')==='expired'?<p className="notice" role="alert">{presentationText(locale,'sessionExpired')}</p>:<Note locale={locale} state={param(search,'state')}/>}
 {(mode==='signup'||mode==='signin')&&<form action="/api/wakaply/google" method="post" className="google-auth">
  <FormMeta locale={locale} from={mode}/>{returnField}
  <button type="submit" className="google-auth-button" disabled={provider!=='supabase'} aria-describedby={provider==='supabase'?undefined:'google-auth-status'}>
   <Image src="/google-g.svg" width={18} height={18} alt="" unoptimized/>{t('google')}
  </button>
  {provider!=='supabase'&&<p id="google-auth-status" className="phase-hint">{t('googleUnavailable')}</p>}
 </form>}
 {provider&&mode==='mfa'&&<div className="form-box phase-form"><p>{t(fromProfile?'mfa':'mfaRequired')}</p>{current&&provider==='supabase'&&<>
  <form action="/api/wakaply/mfa-enroll" method="post"><FormMeta locale={locale} from="mfa"/>{fromProfile&&<input type="hidden" name="returnTo" value="profile"/>}<Button>{t('mfaEnroll')}</Button></form>
  {secret&&<div className="notice"><p>{t('mfaSecret')} <code dir="ltr">{secret}</code></p></div>}
  {factorIds.length>0&&<form action="/api/wakaply/mfa-verify" method="post"><FormMeta locale={locale} from="mfa"/>{fromProfile&&<input type="hidden" name="returnTo" value="profile"/>}
   <Field name="factor" label={t('mfaEnroll')} value={factorIds[0]}>{factorIds.map(id=><option key={id}>{id}</option>)}</Field><Field name="code" label={t('mfaCode')} max={6} autocomplete="one-time-code"/><Button primary>{t('confirm')}</Button>
  </form>}
 </>}</div>}
 {provider&&mode==='invite'&&<p className="phase-hint">{t('inviteHint')}</p>}
 {mode!=='mfa'&&(mode!=='invite'||current)&&<form action={`/api/wakaply/${mode==='invite'?'invite-accept':mode}`} method="post" className="form-box phase-form"><fieldset className="form-controls phase-form" disabled={!provider}>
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
  {mode!=='signin'&&<Link href="/account/signin">{t('signin')}</Link>}{mode!=='signup'&&<Link href="/account/signup">{t('signup')}</Link>}{mode!=='recover'&&<Link href="/account/recover">{t('recover')}</Link>}<Link href="/discover">{t('discover')}</Link>
 </nav></section>;
}
