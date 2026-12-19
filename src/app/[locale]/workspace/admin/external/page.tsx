import {notFound,redirect} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {workspaceIdentity,workspaceIsAdmin,hasAssignedAdminRole} from '@/phase2/workspace-data';
import {mfaLink} from '@/phase2/workspace-return';
import {textFor} from '@/phase2/copy';
import {FormMeta,Button,ModeNote,Note,param,type Search} from '@/phase2/ui';
import {externalText} from '@/external/copy';
import {readExternal,ted} from '@/external/storage';
import {publicationId,statuses} from '@/external/connector';
import {formatDecimal} from '@/insights/summary';
import {countFormat,dateFormat} from '@/services/explore';

export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
const path='/workspace/admin/external';
const syncStates=[...statuses,'busy','disabled'] as const;
function syncDates(){
 const now=Date.now();
 return {today:new Date(now).toISOString().slice(0,10),earliest:new Date(now-30*86400000).toISOString().slice(0,10)};
}
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const t=textFor(locale),e=(key:Parameters<typeof externalText>[1])=>externalText(locale,key);
 const user=await workspaceIdentity(locale);
 if(!user)return <section className="wrap page-section phase-page"><h1>{e('title')}</h1><ModeNote locale={locale}/></section>;
 if(user.aal!=='aal2'&&!user.providers?.includes('test')&&await hasAssignedAdminRole(user))redirect(`/${locale}${mfaLink(`/${locale}${path}`)}`);
 if(!await workspaceIsAdmin(user))return <section className="wrap page-section phase-page"><h1>{e('title')}</h1><Note locale={locale} state="forbidden"/></section>;
 const view=await readExternal(user).catch(()=>null),search=await searchParams;
 const notice=syncStates.find(key=>key===param(search,'sync'));
 const stamp=(value:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value))+' UTC';
 const {today,earliest}=syncDates();
 const enabled=ted.enabled()&&view?.permitted;
 return <section className="wrap page-section phase-page external-admin">
  <Link href="/workspace/admin" className="text-link">{t('admin')}</Link>
  <h1>{e('title')}</h1><p>{e('intro')}</p>
  <section className="form-box phase-form">
   <h2>TED</h2><p><a href={ted.officialUrl}>{ted.attribution}</a> · <a href={ted.termsUrl}>{e('terms')}</a></p>
   <p>{e('coverage')}</p>
   {view?<><p>{e(enabled?'enabled':'disabled')}</p>
    <p>{e('last')}: {view.lastSuccess?stamp(view.lastSuccess):'—'}</p>
    {enabled&&view.paused&&<p>{e('busy')}</p>}
    {enabled&&!view.paused&&<form method="post" action="/api/wakaply/external-sync" className="phase-form">
     <FormMeta from="admin" locale={locale}/><input type="hidden" name="returnTo" value={`/${locale}${path}`}/>
     <p id="ted-limits" className="phase-hint">{e('boundedHelp')}</p>
     <label className="field"><span>{e('day')}</span><input name="day" type="date" required defaultValue={today}
      min={earliest} max={today} aria-describedby="ted-limits"/></label>
     <div className="actions"><Button primary>{e('sync')}</Button></div>
    </form>}</>:<Note locale={locale} state="unavailable"/>}
   {notice&&<p className="notice" role="status">{e(notice)}</p>}
   <Note locale={locale} state={param(search,'state')}/>
   <p className="phase-hint">{e('interpretation')}</p>
  </section>
  {view&&<><section className="form-box phase-form"><h2>{e('history')}</h2>
   {!view.runs.length?<p>{e('noRuns')}</p>:view.runs.map(run=><article className="phase-row" key={run.begun}>
    <h3>{stamp(run.begun)} · {e(run.state)}</h3><p>{e('day')}: {dateFormat(locale,run.day)}</p>
    <p>{e('imported')}: {countFormat(locale,run.imported)} · {e('duplicates')}: {countFormat(locale,run.duplicates)} · {e('excluded')}: {countFormat(locale,run.excluded)}</p>
   </article>)}</section>
   <section className="form-box phase-form"><h2>{e('signals')}</h2>
    {!view.signals.length?<p>{e('empty')}</p>:view.signals.map(signal=><article className="phase-row" key={`${signal.publication}:${signal.lot}`}>
     <h3><a href={ted.noticeUrl(signal.publication)}>{e('official')} <bdi>{signal.publication}</bdi></a>{signal.lot&&<> · <bdi>{signal.lot}</bdi></>}</h3>
     <p>{dateFormat(locale,signal.published)}{signal.language&&<> · <bdi>{signal.language}</bdi></>} · {e(signal.superseded?'superseded':
      signal.outcome==='request'&&signal.deadline&&signal.deadline<today?'expired':signal.outcome)}{signal.reason&&<> · <bdi>{signal.reason}</bdi></>}</p>
     <p>CPV: <bdi>{signal.cpv??'—'}</bdi> · {e('place')}: <bdi>{[signal.country,signal.region].filter(Boolean).join(' / ')||'—'}</bdi></p>
     <p>{e('deadline')}: {signal.deadline?dateFormat(locale,signal.deadline):'—'} · {e('estimate')}: <bdi>{signal.estimate&&signal.currency?formatDecimal(locale,signal.estimate,signal.currency):'—'}</bdi></p>
     {signal.replaces&&<p>{e('replaces')}: {publicationId.safeParse(signal.replaces).success?<a href={ted.noticeUrl(signal.replaces)}><bdi>{signal.replaces}</bdi></a>:<bdi>{signal.replaces}</bdi>}</p>}
     {signal.related&&<p><a href={ted.noticeUrl(signal.related)}>{e('related')}: <bdi>{signal.related}</bdi></a></p>}
    </article>)}</section></>}
 </section>;
}
