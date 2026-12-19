import type {Locale} from '@/i18n/locales';
import {countryName,dateFormat,countFormat} from '@/services/explore';
import {FormMeta,Note,Button,Check,Field} from '@/phase2/ui';
import {textFor} from '@/phase2/copy';
import {formatDecimal} from '@/insights/summary';
import type {Identity} from '@/phase2/db';
import {evidenceText} from './copy';
import {ownerEvidence,reviewEvidence,publicEvidenceEnabled} from './data';
import {readOwnerClusterConsent} from './cluster-service';
import {clusterText} from './cluster-copy';
import {purposes} from '@/insights/model';
import {requirements} from './cluster-engine';
import {facetText,insightText} from '@/insights/copy';
import {evidenceReasons,evidenceStates,type Eligibility,type EvidenceReason,type EvidenceState} from './model';
const label=(locale:Locale,state:EvidenceState)=>state==='pending'?textFor(locale)('pending_review'):
 state==='approved'?evidenceText(locale,'verified'):state==='rejected'||state==='withdrawn'?textFor(locale)(state):evidenceText(locale,state);
const eligibility=(locale:Locale,value:Eligibility)=>value==='withdrawn'?textFor(locale)('withdrawn'):evidenceText(locale,value);
const reason=(locale:Locale,value:EvidenceReason)=>value==='duplicate'?textFor(locale)('duplicate'):evidenceText(locale,value);
const statesToWithdraw=['pending','approved','requires_changes','suspended','expired','rejected'];

export async function ContributionPanel({locale,user,id,problem}:{locale:Locale;user:Identity;id:string;problem:boolean}){
 const t=textFor(locale), e=(k:Parameters<typeof evidenceText>[1])=>evidenceText(locale,k);
 const data=await ownerEvidence(user,id).catch(()=>null);
 const meta=<><FormMeta locale={locale} from="request-editor"/><input name="id" type="hidden" value={id}/></>;
 return <section className="form-box phase-form evidence-panel" aria-label={e('title')}><h2>{e('title')}</h2><p>{e('notice')}</p>{problem&&<p role="alert">{e('limit')}</p>}
  {!data?<Note locale={locale} state="unavailable"/>:<>
   <p>{eligibility(locale,data.eligibility)}{data.country&&<> · {countryName(locale,data.country)}</>}</p>
   {data.history.length>0&&<ul>{data.history.map((row,i)=><li key={`${row.at}-${i}`}><strong>{label(locale,row.state)}</strong> · {e(row.topic)} · {dateFormat(locale,row.at)}
    {row.reason&&<> · {reason(locale,row.reason)}</>}</li>)}</ul>}
   {data.eligibility==='eligible'&&data.topics.length>0&&!data.history.some(row=>['pending','approved','suspended'].includes(row.state))&&
    <form method="post" action="/api/wakaply/evidence-submit" className="phase-form">{meta}
     <Field label={e('topic')} name="topic"><option value="">{t('choose')}</option>{data.topics.map(k=><option key={k} value={k}>{e(k)}</option>)}</Field>
     <Check name="aggregate-opt-in" label={e('opt')} required/><Button>{e('submit')}</Button>
    </form>}
   {data.history.some(row=>statesToWithdraw.includes(row.state))&&<form method="post" action="/api/wakaply/evidence-withdraw">{meta}<Button>{e('revoke')}</Button></form>}
   {data.history.some(row=>row.state==='approved')&&<ExternalClusterConsent locale={locale} user={user} id={id}/>}
  </>}
 </section>;
}

async function ExternalClusterConsent({locale,user,id}:{locale:Locale;user:Identity;id:string}){
 const row=await readOwnerClusterConsent(user,id).catch(()=>null);
 if(!row)return null;
 const i=(k:Parameters<typeof insightText>[1])=>insightText(locale,k);
 const c=(k:Parameters<typeof clusterText>[1])=>clusterText(locale,k);
 return <section className="phase-form">
  <h3>{i('consent')}</h3><p>{c('ownerNotice')}</p>
  <p>{c(row.state)}</p>
  {row.state!=='revoked'&&<form method="post" action="/api/wakaply/cluster-consent" className="phase-form">
   <FormMeta locale={locale} from="request-editor"/><input type="hidden" name="id" value={id}/>
   <input type="hidden" name="revision" value={row.revision}/><input type="hidden" name="op" value={row.state==='missing'?'grant':'revoke'}/>
   {row.state==='missing'?<>
    <Field label={c('purpose')} name="purpose"><option value="">{textFor(locale)('choose')}</option>{purposes.map(v=><option key={v} value={v}>{facetText(locale,v)}</option>)}</Field>
    <Field label={c('requirement')} name="requirement"><option value="">{textFor(locale)('choose')}</option>{requirements.map(v=><option key={v} value={v}>{c(v)}</option>)}</Field>
    <Check name="cluster-opt-in" label={i('authority')} required/><Button>{i('allow')}</Button>
   </>:<Button>{i('revoke')}</Button>}
  </form>}
 </section>;
}

export async function EvidenceModeration({locale,user,filter}:{locale:Locale;user:Identity;filter:string}){
 const e=(k:Parameters<typeof evidenceText>[1])=>evidenceText(locale,k),t=textFor(locale);
 const state=evidenceStates.find(v=>v===filter)??(filter==='all'?'all':'pending');
 const data=await reviewEvidence(user,state).catch(()=>null);
 const meta=<FormMeta locale={locale} from="admin"/>;
 const stateSelect=<Field name="evidenceState" label={t('requestStatus')} value={state}><option value="all">{t('all')}</option>
  {evidenceStates.filter(v=>v!=='expired').map(v=><option key={v} value={v}>{label(locale,v)}</option>)}</Field>;
 return <section className="form-box phase-form evidence-panel" id="public-evidence"><h2>{e('review')}</h2><p className="phase-hint">{e('notice')}</p>
  {!data?<Note locale={locale} state="unavailable"/>:<>
   <form action={`/${locale}/workspace/admin`} method="get" className="actions">{stateSelect}<Button>{t('search')}</Button></form>
   {data.queue.length===0&&<p>{t('noEntries')}</p>}
   {data.queue.map(item=><article key={item.revision} className="phase-row"><h3>{e(item.topic)}</h3>
    <p>{countryName(locale,item.country)} · <bdi>{item.period}</bdi> · {label(locale,item.state)} · {eligibility(locale,item.eligibility)}</p>
    <p>{item.quantityPresent?t('quantity')+' ✓':''} {item.budgetPresent?t('budget')+' ✓':''} {item.reason&&reason(locale,item.reason)}</p>
   {item.history.length>0&&<details><summary>{t('audit')}</summary><ul>{item.history.map(version=><li key={version.revision}>
    {e(version.topic)} · {label(locale,version.state)} · {dateFormat(locale,version.at)}{version.reason&&<> · {reason(locale,version.reason)}</>}
   </li>)}</ul></details>}
    {!item.self&&<>
     {(item.state==='pending'||item.state==='approved')&&<form action="/api/wakaply/evidence-review" method="post" className="phase-form">{meta}
      <input name="id" type="hidden" value={item.caseId}/><input name="evidenceState" type="hidden" value={state}/>
      <Field name="reason" label={t('reasonReview')} value={item.state==='pending'?'verified':'policy'}>{evidenceReasons.filter(v=>item.state==='pending'||v!=='verified').map(v=><option key={v} value={v}>{reason(locale,v)}</option>)}</Field>
      <div className="actions">{item.state==='pending'?<>
       <button type="submit" className="button primary" name="decision" value="approved">{t('approve')}</button>
       <button type="submit" className="button secondary" name="decision" value="requires_changes">{e('requires_changes')}</button>
       <button type="submit" className="button secondary" name="decision" value="rejected">{t('reject')}</button>
      </>:<button type="submit" className="button secondary" name="decision" value="suspended">{e('suspended')}</button>}</div>
     </form>}
     <form action="/api/wakaply/evidence-restrict" method="post">{meta}<input name="id" type="hidden" value={item.caseId}/><input name="evidenceState" type="hidden" value={state}/>
      <button type="submit" name="decision" value={item.blocked?'restore':'restrict'} className="text-link">{e(item.blocked?'restore':'restrict')}</button>
     </form>
    </>}
   </article>)}
   <h2>{e('aggregate')}</h2>{!(data.enabled&&publicEvidenceEnabled())&&<p role="status">{e('off')}</p>}
   {data.groups.length===0&&<p>{t('noEntries')}</p>}
   {data.groups.map(item=><article key={`${item.topic}:${item.country}:${item.period}`} className="phase-row"><h3>{e(item.topic)} · {countryName(locale,item.country)}</h3>
    <p><bdi>{item.period}</bdi> · {e('records')}: {countFormat(locale,item.records)} / {countFormat(locale,item.contributors)} · {e(item.ready?'ready':'suppressed')}</p>
    {item.statistics.budgets.length>0&&<ul>{item.statistics.budgets.map(b=><li key={`${b.currency}:${b.basis}`}>{e('median')}: <bdi>{formatDecimal(locale,b.median,b.currency)}</bdi> · {t(b.basis)} · {countFormat(locale,b.observations)}</li>)}</ul>}
    {item.ready&&data.enabled&&publicEvidenceEnabled()&&<form action="/api/wakaply/evidence-publish" method="post" className="phase-form">{meta}
     <input type="hidden" name="topic" value={item.topic}/><input type="hidden" name="country" value={item.country}/><input type="hidden" name="period" value={item.period}/><input type="hidden" name="evidenceState" value={state}/>
     <Check name="confirm-publication" label={e('publishConfirm')} required/><Button>{e('publish')}</Button>
    </form>}
   </article>)}
   <h2>{e('publication')}</h2>{data.published.length===0&&<p>{t('noEntries')}</p>}
   {data.published.map(item=><article key={item.id} className="phase-row"><h3>{e(item.topic)} · {countryName(locale,item.country)}</h3>
    <p><bdi>{item.period}</bdi> · {item.visible&&publicEvidenceEnabled()?t('published'):e('suppressed')}</p>
    {item.state==='published'&&<form action="/api/wakaply/evidence-suspend" method="post">{meta}<input type="hidden" name="id" value={item.id}/><input type="hidden" name="evidenceState" value={state}/><Button>{e('suspended')}</Button></form>}
   </article>)}
   <h2>{t('audit')}</h2>{data.audit.length===0?<p>{t('noEntries')}</p>:<ul>{data.audit.map((row,i)=><li key={`${row.at}-${i}`}>
    {dateFormat(locale,row.at)} · {row.state?label(locale,row.state):row.event==='evidence.submitted'?e('submit'):row.event==='evidence.published'?e('publish'):t('audit')}
    {row.reason&&<> · {reason(locale,row.reason)}</>}</li>)}</ul>}
  </>}
 </section>;
}
