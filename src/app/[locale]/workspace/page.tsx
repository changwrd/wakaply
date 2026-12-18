import {notFound,redirect} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {Link} from '@/i18n/routing';
import {countFormat} from '@/services/explore';
import {isUuid} from '@/phase2/rules';
import {workspaceIdentity,workspaceOverview} from '@/phase2/workspace-data';
import {textFor} from '@/phase2/copy';
import {Note,ModeNote,param,type Search} from '@/phase2/ui';
import {WorkspaceHeading,WorkspaceEmpty,RequestCard,SavedCard} from '@/phase2/workspace-ui';

export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 if(!user)return <section className="wrap page-section phase-page"><h1>{t('personal')}</h1><ModeNote locale={locale}/><div className="phase-workdesk"><section className="form-box phase-form"><h2>{t('myRequests')}</h2><Link className="text-link" href="/express-a-need">{t('express')}</Link></section><section className="form-box phase-form"><h2>{t('savedReports')}</h2><Link className="text-link" href="/discover">{t('explore')}</Link></section></div></section>;
 const legacy=param(search,'edit');if(isUuid(legacy))redirect(`/${locale}/workspace/requests/new?edit=${legacy}`);
 const data=await workspaceOverview(user).catch(()=>null);
 const display=data?.profile?.display_name.trim()||user.email.split('@')[0];
 return <section className="wrap page-section phase-page workspace-page">
  <WorkspaceHeading label={t('overview')} title={t('personal')}><Link className="button primary" href="/workspace/requests/new">{t('express')}</Link></WorkspaceHeading>
  <Note locale={locale} state={param(search,'state')}/>
  {data?<>
   <div className="workspace-welcome"><h2>{t('welcome')} <bdi>{display}</bdi></h2><p>{t('welcomeNote')}</p></div>
   <dl className="workspace-counts">{([['openRequests',data.counts.open],['fulfilled',data.counts.fulfilled],['savedReports',data.counts.saved]] as const).map(([key,value])=><div key={key}><dt>{t(key)}</dt><dd>{countFormat(locale,Number(value))}</dd></div>)}</dl>
   <div className="workspace-overview"><section className="workspace-panel"><div className="workspace-panel-head"><h2>{t('recentRequests')}</h2><Link className="text-link" href="/workspace/requests">{t('viewRequests')}</Link></div>
    {data.requests.length?data.requests.map(row=><RequestCard key={row.id} locale={locale} row={row}/>):<WorkspaceEmpty kind="requests" title={t('emptyRequestsTitle')} detail={t('emptyRequestsNote')}/>}
   </section><section className="workspace-panel"><div className="workspace-panel-head"><h2>{t('recentSaved')}</h2><Link className="text-link" href="/workspace/saved">{t('viewSaved')}</Link></div>
    {data.saved.length?data.saved.map(row=><SavedCard key={row.report_key} locale={locale} row={row}/>):<WorkspaceEmpty kind="saved" title={t('emptySavedTitle')} detail={t('emptySavedNote')}><Link className="text-link" href="/discover">{t('explore')}</Link></WorkspaceEmpty>}
   </section></div>
  </>:<Note locale={locale} state="unavailable"/>}
 </section>;
}