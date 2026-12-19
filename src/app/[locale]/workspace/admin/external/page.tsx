import {notFound,redirect} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {workspaceIdentity,workspaceIsAdmin,hasAssignedAdminRole} from '@/phase2/workspace-data';
import {mfaLink} from '@/phase2/workspace-return';
import {textFor} from '@/phase2/copy';
import {FormMeta,Button,Check,ModeNote,Note,param,type Search} from '@/phase2/ui';
import {externalText} from '@/external/copy';
import {readExternal,ted} from '@/external/storage';
import {publicationId,statuses} from '@/external/connector';
import {formatDecimal} from '@/insights/summary';
import {countFormat,dateFormat} from '@/services/explore';
import {cpvInfo} from '@/external/cpv';
import {externalAiSetup,externalOutcomeClass} from '@/external/interpret';

export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
const path='/workspace/admin/external';
const syncStates=[...statuses,'busy','disabled'] as const;
const themeKey=(theme:string)=>`theme_${theme}` as Parameters<typeof externalText>[1];
const outcomeKey=(value:string)=>value as Parameters<typeof externalText>[1];
const aiMessage=(key:string|undefined)=>{
 if(!key)return null;
 if(key==='reviewed'||key==='completed'||key==='cached')return 'aiCompleted';
 if(key==='failure')return 'aiFailure';
 if(key==='permission')return 'aiPermission';
 if(key==='disabled')return 'aiDisabled';
 if(key==='unavailable')return 'aiUnavailable';
 if(key==='budget')return 'aiBudget';
 if(key==='limited')return 'aiLimited';
 if(key==='busy')return 'aiBusy';
 if(key==='stale')return 'aiStale';
 return null;
};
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
 const aiState=aiMessage(param(search,'ai')),ai=externalAiSetup(),aiReady=ai.status==='ready'?ai:null;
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
   {aiState&&<p className="notice" role="status">{e(aiState)}</p>}
   <Note locale={locale} state={param(search,'state')}/>
   <p className="phase-hint">{e('interpretation')}</p>
  </section>
  {view&&<><section className="form-box phase-form"><h2>{e('history')}</h2>
   {!view.runs.length?<p>{e('noRuns')}</p>:view.runs.map(run=><article className="phase-row" key={run.begun}>
    <h3>{stamp(run.begun)} · {e(run.state)}</h3><p>{e('day')}: {dateFormat(locale,run.day)}</p>
    <p>{e('imported')}: {countFormat(locale,run.imported)} · {e('duplicates')}: {countFormat(locale,run.duplicates)} · {e('excluded')}: {countFormat(locale,run.excluded)}</p>
   </article>)}</section>
   <section className="form-box phase-form"><h2>{e('signals')}</h2>
    {!aiReady&&<p className="phase-hint">{e(ai.status==='disabled'?'aiDisabled':'aiUnavailable')}</p>}
    {!view.signals.length?<p>{e('empty')}</p>:view.signals.map(signal=><article className="phase-row" key={`${signal.publication}:${signal.lot}`}>
     <h3><a href={ted.noticeUrl(signal.publication)}>{e('official')} <bdi>{signal.publication}</bdi></a>{signal.lot&&<> · <bdi>{signal.lot}</bdi></>}</h3>
     <p>{dateFormat(locale,signal.published)}{signal.language&&<> · <bdi>{signal.language}</bdi></>} · {e(signal.superseded?'superseded':
      signal.outcome==='request'&&signal.deadline&&signal.deadline<today?'expired':signal.outcome)}{signal.reason&&<> · <bdi>{signal.reason}</bdi></>}</p>
     <p>{e('cpv')}: <bdi>{signal.cpv??'—'}</bdi>{cpvInfo(signal.cpv)?.title&&<> · <bdi lang="en">{cpvInfo(signal.cpv)!.title}</bdi></>}
      {signal.cpv&&!cpvInfo(signal.cpv)?.title&&<> · {e('cpvUnknown')}</>} · {e(themeKey(cpvInfo(signal.cpv)?.theme??'unclear'))} · {e('place')}: <bdi>{[signal.country,signal.region].filter(Boolean).join(' / ')||'—'}</bdi></p>
     <p>{e('deadline')}: {signal.deadline?dateFormat(locale,signal.deadline):'—'} · {e('estimate')}: <bdi>{signal.estimate&&signal.currency?formatDecimal(locale,signal.estimate,signal.currency):'—'}</bdi></p>
     {signal.replaces&&<p>{e('replaces')}: {publicationId.safeParse(signal.replaces).success?<a href={ted.noticeUrl(signal.replaces)}><bdi>{signal.replaces}</bdi></a>:<bdi>{signal.replaces}</bdi>}</p>}
     {signal.related&&<p><a href={ted.noticeUrl(signal.related)}>{e('related')}: <bdi>{signal.related}</bdi></a></p>}
     {view.interpretations.filter(item=>item.publication===signal.publication&&item.lot===(signal.lot??'')).map(item=><div className="external-ai-result" key={item.id}>
      <p><span className="tag">{e('aiAssisted')}</span> {e('aiNotFact')}</p>
      {item.state==='pending'?<p>{e('aiPending')}</p>:item.state==='failed'?<p>{e('aiFailed')}</p>:item.result&&<>
       <dl className="demand-facts">
        <div><dt>{e('aiTheme')}</dt><dd>{e(themeKey(item.result.theme))}</dd></div>
        <div><dt>{e('aiOutcome')}</dt><dd>{e(outcomeKey(item.result.outcomeClass))}</dd></div>
        <div><dt>{e('aiRelationship')}</dt><dd>{e(item.result.relationship as Parameters<typeof externalText>[1])}</dd></div>
       </dl>
       {item.result.limitations.length>0&&<p>{e('aiLimitations')}: {item.result.limitations.map(limit=>e(limit as Parameters<typeof externalText>[1])).join(' · ')}</p>}
       {item.related.length>0&&<p>{e('aiRelated')}: {item.related.map(related=><a key={related.publication} href={ted.noticeUrl(related.publication)}><bdi>{related.publication}</bdi></a>)}</p>}
       <p>{item.review?e(item.review==='accepted'?'aiReviewAccepted':'aiReviewRejected'):e('aiReviewPending')}</p>
       <form method="post" action="/api/wakaply/external-interpret-review" className="actions">
        <FormMeta from="admin" locale={locale}/><input type="hidden" name="returnTo" value={`/${locale}${path}`}/><input type="hidden" name="id" value={item.id}/>
        {item.review?<button name="decision" value="reopen" className="button secondary">{e('aiReopen')}</button>:
         <><button name="decision" value="accepted" className="button secondary">{e('aiAccept')}</button><button name="decision" value="rejected" className="button secondary">{e('aiReject')}</button></>}
       </form>
      </>}
     </div>)}
     {aiReady&&!view.interpretations.some(item=>item.publication===signal.publication&&item.lot===(signal.lot??'')&&(item.state==='succeeded'||item.state==='pending'))&&
      <form method="post" action="/api/wakaply/external-interpret" className="phase-form external-ai-form">
       <FormMeta from="admin" locale={locale}/><input type="hidden" name="returnTo" value={`/${locale}${path}`}/>
        <input type="hidden" name="publication" value={signal.publication}/><input type="hidden" name="lot" value={signal.lot??''}/>
       <input type="hidden" name="quote" value={aiReady.quote}/>
       <p className="phase-hint">{e('aiMaxCost')}: <bdi>{formatDecimal(locale,aiReady.maximum,'USD')}</bdi></p>
       <Check name="external-ai-approve" label={e('aiApprove')} required/>
       <Check name="external-ai-confirm" label={`${e('aiConfirmCost')} (${formatDecimal(locale,aiReady.maximum,'USD')})`} required/>
       <div className="actions"><Button>{e('aiRun')}</Button></div>
      </form>}
     <p className="phase-hint">{e('aiOutcome')}: {e(outcomeKey(externalOutcomeClass(signal.outcome,signal.reason)))}</p>
    </article>)}</section></>}
 </section>;
}
