import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {Link} from '@/i18n/routing';
import {textFor} from '@/phase2/copy';
import {FormMeta,LocaleOptions,Field,Button,Note,ModeNote,param,type Search} from '@/phase2/ui';
import {workspaceIdentity,workspaceProfile} from '@/phase2/workspace-data';
import {initials} from '@/phase2/workspace-model';
import {WorkspaceHeading} from '@/phase2/workspace-ui';

export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 const data=user?await workspaceProfile(user).catch(()=>null):null;
 const methods={google:'googleMethod',email:'emailMethod',test:'testMethod'} as const;
 return <section className="wrap page-section phase-page workspace-page">
  <WorkspaceHeading label={t('personal')} title={t('profile')} detail={t('profileNote')}/>
  <Note locale={locale} state={param(search,'state')}/>
  {!user?<ModeNote locale={locale}/>:!data?<Note locale={locale} state="unavailable"/>:<div className="workspace-profile">
   <form className="workspace-panel phase-form" method="post" action="/api/wakaply/profile"><FormMeta locale={locale} from="profile"/>
    <div className="workspace-identity"><span className="workspace-avatar" aria-hidden="true">{initials(data.display_name||user.email.split('@')[0],locale)}</span><div>
     <h2>{t('profileDetails')}</h2>{data.display_name&&<p dir="auto">{data.display_name}</p>}
    </div></div>
    <Field name="displayName" label={t('displayName')} value={data.display_name} max={100} optional/>
    <label className="phase-field">{t('verifiedEmail')}<input type="email" readOnly value={user.email} dir="ltr"/></label>
    <Field name="preference" label={t('language')} value={data.locale||locale}><LocaleOptions/></Field><Button primary>{t('saveChanges')}</Button>
   </form>
   <section className="workspace-panel phase-form"><h2>{t('connectedAuth')}</h2>
    {user.providers?.length?<ul className="workspace-methods">{user.providers.map(provider=><li key={provider}>{t(methods[provider])}</li>)}</ul>:<p>{t('authMethodUnavailable')}</p>}
    <div className="workspace-security"><h3>{t('mfa')}</h3>{user.providers?.includes('test')?<p>{t('mfaTestUnavailable')}</p>:<>
     {user.aal==='aal2'&&<p>{t('mfaSession')}</p>}
     <Link className="text-link" href="/account/mfa?from=profile">{t('manageMfa')}</Link>
    </>}</div>
   </section>
  </div>}
 </section>;
}