import {randomUUID} from 'node:crypto';
import {ArrowRight,LockKeyhole} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from '@/i18n/routing';
import {languages,locales,type Locale} from '@/i18n/locales';
import {countFormat,countryName,dateFormat} from '@/services/explore';
import {BusinessHeading,BusinessMeta} from '@/phase2/business-ui';
import {businessHref,managesBusiness} from '@/phase2/business-model';
import type {Organization} from '@/phase2/business-data';
import type {Identity} from '@/phase2/db';
import {textFor} from '@/phase2/copy';
import {Button,Check,Field,Note,param,type Search} from '@/phase2/ui';
import {isUuid} from '@/phase2/rules';
import {dashboardText,facetText,insightText,presentationText} from './copy';
import {insightConfig,loadInsights,type Finding,type InsightsOverview,type ReviewPair} from './storage';
import {features,insightViews,purposes,type InsightSource} from './model';
import {AnalysisForm} from './run-form';
import {formatDecimal,summarizeEvidence} from './summary';
import {DraftCompletion} from '@/phase2/draft-completion';

const tabs=['overview',...insightViews,'consent','history'] as const;
const outcomes=['completed','empty','budget','interrupted','unavailable','failure','disabled','running'] as const;
const reviewActions=[['confirmed','confirmAs'],['related','markRelated'],['dismissed','dismiss'],['insufficient','insufficient'],['suggested','reopen']] as const;
const text=(locale:Locale)=> (key:Parameters<typeof insightText>[1])=>insightText(locale,key);
const labels=(locale:Locale)=> (key:Parameters<typeof dashboardText>[1])=>dashboardText(locale,key);
const words=(locale:Locale)=> (key:Parameters<typeof presentationText>[1])=>presentationText(locale,key);
const coverage=(locale:Locale,n:number,total:number)=>presentationText(locale,'coverage')
 .replace('{n}',countFormat(locale,n)).replace('{total}',countFormat(locale,total));
const stateFor=(locale:Locale,state:ReviewPair['state'])=>state==='insufficient'?insightText(locale,'insufficient'):
 dashboardText(locale,({suggested:'awaiting',confirmed:'confirmedEquivalent',related:'relatedStatus',dismissed:'dismissedStatus'} as const)[state]);
const datetime=(locale:Locale,date:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(date));
const url=(org:string,query:Record<string,string>={})=>businessHref('insights',org,query);

function Comparison({pair,locale}:{pair:ReviewPair;locale:Locale}){
 const i=text(locale),d=labels(locale),w=words(locale),t=textFor(locale);
 const identity=(label:string,row:InsightSource)=><><span className="insight-record-label">{label}</span><bdi>{row.description}</bdi>
  <small><bdi>{dateFormat(locale,row.date)}</bdi>{row.location&&<> · <bdi>{row.location}</bdi></>}</small></>;
 const values=(row:InsightSource):[string,ReactNode][]=>[
  [t('reason'),row.reasonUnavailable&&<bdi>{row.reasonUnavailable}</bdi>],
  [t('type'),t(row.kind)], [t('category'),t(row.category)],
  [t('city'),row.location&&<bdi>{row.location}</bdi>], [t('country'),countryName(locale,row.country)],
  [d('recordedQuantity'),row.quantity===null?null:<><bdi>{formatDecimal(locale,row.quantity)}</bdi> {row.quantityUnit?<bdi>{row.quantityUnit}</bdi>:<small>({w('unitUnknown')})</small>}</>],
  [t('budget'),row.budget===null?null:<><bdi>{formatDecimal(locale,row.budget,row.currency)}</bdi> · {t(row.budgetUnit as 'total'|'unit'|'hour'|'day')}</>],
  [t('recordDate'),dateFormat(locale,row.date)], [t('language'),languages[locales.indexOf(row.language)]],
  [i('purpose'),row.purpose&&facetText(locale,row.purpose)], [i('feature'),row.feature&&facetText(locale,row.feature)],
 ];
 // Compare recorded values, not inferred compatibility or translated surface labels.
 const recorded=(row:InsightSource)=>[row.reasonUnavailable,row.kind,row.category,row.location,row.country,
  row.quantity&&JSON.stringify([row.quantity,row.quantityUnit??null]),row.budget&&JSON.stringify([row.budget,row.currency,row.budgetUnit]),row.date,row.language,row.purpose,row.feature];
 const [a,b]=[recorded(pair.left),recorded(pair.right)],right=values(pair.right);
 return <table className="insight-comparison"><thead><tr><th scope="col">{i('evidence')}</th><th scope="col">{identity(w('recordA'),pair.left)}</th>
  <th scope="col">{identity(w('recordB'),pair.right)}</th></tr></thead><tbody>{values(pair.left).map(([label,value],index)=>{
   const compared=Boolean(a[index]&&b[index]),same=compared&&a[index]===b[index];
   return <tr key={label} data-different={compared&&!same?true:undefined}><th scope="row">{label}
    {compared&&(index===1||index===2||index===5||index===6||index===9||index===10)&&<small>{d(same?'same':'difference')}</small>}</th>
    <td>{value||d('none')}</td><td>{right[index][1]||d('none')}</td></tr>;
  })}</tbody></table>;
}
function PairCard({pair,locale,org,manage,open=false}:{pair:ReviewPair;locale:Locale;org:string;manage:boolean;open?:boolean}){
 const i=text(locale),d=labels(locale),w=words(locale);
 return <details className="insight-pair insight-row" open={open||undefined}>
  <summary><span className="insight-pair-title"><bdi>{pair.left.description}</bdi><bdi>{pair.right.description}</bdi></span><span className="insight-pair-meta">
   <span className="tag">{stateFor(locale,pair.state)}</span><small>{d('detection')}: {pair.method==='exact'?i('exact'):d('assisted')}</small></span></summary>
  {pair.state==='suggested'&&<p className="phase-hint">{i(pair.verdict==='equivalent'?'compatibleNote':pair.verdict==='related'?'alternativeNote':'unclearNote')}</p>}
  <Comparison pair={pair} locale={locale}/>
  {manage&&<div className="insight-review"><p className="phase-hint" id={`review-${pair.id}`}>{pair.state==='suggested'?d('confirmEffect'):w(pair.state==='confirmed'?'confirmedEffect':'reviewedEffect')}</p>
   <form action="/api/wakaply/insight-review" method="post" className="actions" aria-describedby={`review-${pair.id}`}>
    <BusinessMeta locale={locale} org={org}/><input name="id" type="hidden" value={pair.id}/><input name="revision" type="hidden" value={pair.version}/>
    {reviewActions.filter(([state])=>state!==pair.state).map(([state,label])=><button type="submit" key={state} className={`button ${state==='confirmed'?'primary':'secondary'} small`} name="decision" value={state}>
     {label==='confirmAs'?d(label):i(label)}</button>)}
   </form>
  </div>}
  {pair.history.length>0&&<div className="insight-audit"><h4>{i('audit')}</h4><ul className="insight-list">{pair.history.map((entry,index)=><li key={`${entry.at}-${index}`}>
   <div><strong><bdi>{entry.self===true?w('you'):entry.self===false&&entry.reviewer?entry.reviewer:w('reviewerUnknown')}</bdi></strong> <time dateTime={entry.at}><bdi>{datetime(locale,entry.at)} UTC</bdi></time></div>
   <div>{stateFor(locale,entry.previous)} <ArrowRight className="directional" aria-hidden="true" size={14}/> <strong>{stateFor(locale,entry.decision)}</strong></div>
  </li>)}</ul></div>}
 </details>;
}
function FindingRow({finding,locale,org}:{finding:Finding;locale:Locale;org:string}){
 const i=text(locale),d=labels(locale),w=words(locale),t=textFor(locale),summary=summarizeEvidence([finding.left,finding.right]);
 return <article className="insight-row insight-finding"><h4><bdi>{finding.left.description}</bdi></h4>
  {finding.right.description!==finding.left.description&&<p><bdi>{finding.right.description}</bdi></p>}
  <dl className="insight-summary-values">
   <div><dt>{d('sourceRecords')}</dt><dd>{countFormat(locale,summary.count)}</dd></div>
   <div className="insight-key-value"><dt>{d('recordedQuantity')}</dt><dd>{summary.quantities.length?summary.quantities.map(q=><span key={q.unit??''}><bdi>{formatDecimal(locale,q.amount)}</bdi>{q.unit&&<> <bdi>{q.unit}</bdi></>} <small>{coverage(locale,q.count,summary.count)}</small></span>):d('none')}</dd></div>
   <div className="insight-key-value"><dt>{d('statedTotal')}</dt><dd>{summary.budgets.length?summary.budgets.map(b=><span key={b.currency}><bdi>{formatDecimal(locale,b.amount,b.currency)}</bdi> <small>{coverage(locale,b.count,summary.count)}</small></span>):d('none')}</dd></div>
   <div className="insight-key-value"><dt>{d('unitRange')}</dt><dd>{summary.rates.length?summary.rates.map((r,index)=><span key={index}><bdi>{formatDecimal(locale,r.low,r.currency)}{r.low!==r.high&&<> – {formatDecimal(locale,r.high,r.currency)}</>}</bdi>{r.unit&&<> / <bdi>{r.unit}</bdi></>} <small>{coverage(locale,r.count,summary.count)}</small></span>):d('none')}</dd></div>
   <div><dt>{t('city')}</dt><dd>{summary.places.map((p,index)=><span key={index}><bdi>{p.location}</bdi>{p.location?', ':''}{countryName(locale,p.country)}</span>)}</dd></div>
   <div><dt>{t('recordDate')}</dt><dd>{summary.earliest?<bdi>{dateFormat(locale,summary.earliest)}{summary.latest!==summary.earliest&&summary.latest&&<> – {dateFormat(locale,summary.latest)}</>}</bdi>:d('none')}</dd></div>
  </dl>
  <p className="phase-hint">{summary.quantities.some(q=>q.unit===null)&&d('unitsMissing')} {summary.rates.some(r=>r.derived>0)&&d('division')} {summary.rates.some(r=>r.rounded)&&d('rounding')}</p>
  {finding.overlap&&<p className="notice">{d('overlap')}</p>}
  {finding.alternatives.length>0?<div className="insight-alternatives"><strong>{d('alternatives')}</strong><ul className="insight-list">{finding.alternatives.map(a=><li key={a.id}><Link className="text-link" href={url(org,{view:'confirmed',pair:a.pairId})}><bdi>{a.description}</bdi></Link></li>)}</ul></div>:<p className="phase-hint">{w('noAlternatives')}</p>}
  <Link className="text-link" href={url(org,{view:'confirmed',pair:finding.id})}>{i('evidence')} <ArrowRight size={15} className="directional" aria-hidden="true"/></Link>
 </article>;
}
function History({runs,locale}:{runs:InsightsOverview['runs'];locale:Locale}){
 const i=text(locale),d=labels(locale),w=words(locale);
 return <section className="insight-stream"><h3>{i('history')}</h3>{runs.length===0?<p>{w('noAnalysis')}</p>:<ol className="insight-list">{runs.map(run=><li className="insight-row insight-history" key={run.id}>
  <div className="insight-row-heading"><strong>{i(run.status)}</strong> <time dateTime={run.at}><bdi>{datetime(locale,run.at)} UTC</bdi></time></div>
  {run.byVisible&&<p>{d('initiator')}: <bdi>{run.bySelf?w('you'):run.by||w('initiatorUnknown')}</bdi></p>}
  <dl className="insight-summary-values">{([
   [d('considered'),run.considered],[i('excluded'),run.excluded],[d('outside'),run.outsideWindow],
   [d('generated'),run.suggestions],[i('exact'),run.exact],[d('assisted'),run.ai],
  ] as const).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value===null?d('none'):countFormat(locale,value)}</dd></div>)}</dl>
 </li>)}</ol>}</section>;
}
export async function DemandInsights({locale,user,org,search}:{locale:Locale;user:Identity;org:Organization;search:Search}){
 const i=text(locale),d=labels(locale),w=words(locale),t=textFor(locale),requested=param(search,'view');
 const view=tabs.find(tab=>tab===requested)??'overview';
 const sale=param(search,'sale'),pair=param(search,'pair');
 const target=isUuid(pair)?pair:undefined,targetSale=view==='consent'&&isUuid(sale)?sale:undefined;
 const data=await loadInsights(user,org.id,view,targetSale,target).catch(()=>null);
 const manage=managesBusiness(org.role),setup=insightConfig(),notice=param(search,'insight');
 const status=outcomes.find(value=>value===notice)??(notice==='busy'?'running':undefined);
 const tabName=(tab:typeof tabs[number])=>tab==='overview'?d('overview'):i(tab);
 const extraTabs=['dismissed','consent','history'] as const;
 const currentExtra=extraTabs.find(tab=>tab===view);
 const feedback=param(search,'feedback');
 const confirmation=param(search,'state')==='done'&&data
  ?feedback==='confirmed'&&data.target?.state==='confirmed'?w('reviewConfirmed')
   :feedback==='suggested'&&data.target?.state==='suggested'?w('reviewReopened')
   :feedback==='revoked'&&data.sources.some(row=>row.id===targetSale&&row.consentState==='revoked')?w('permissionRevoked'):null
  :null;
 const tabLink=(tab:typeof tabs[number])=><Link aria-current={view===tab?'page':undefined} prefetch={false}
  href={url(org.id,{view:tab})}>{tabName(tab)}{data&&(insightViews as readonly string[]).includes(tab)&&<> · {countFormat(locale,tab==='confirmed'?data.confirmed+data.related:data[tab as 'suggested'|'dismissed'])}</>}</Link>;
 return <div className="insight-space">
  <DraftCompletion viewer={user.id} completed={param(search,'completed')}/>
  <BusinessHeading title={i('title')} detail={i('intro')}/>
  {status&&<p role="status" className="notice">{i(status)}</p>}{confirmation&&<p role="status" className="notice">{confirmation}</p>}{notice==='rate'&&<Note locale={locale} state="rateLimited"/>}
  {!data?<p role="status" className="notice">{i('unavailable')}</p>:<>
   <dl className="insight-kpis">{([
    [i('eligible'),data.eligible],[d('confirmedEquivalent'),data.confirmed],[d('relatedStatus'),data.related],[d('awaiting'),data.suggested],
    [i('excluded'),data.noAnonymized+data.noExternal],
   ] as const).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{countFormat(locale,value)}</dd></div>)}
   <div><dt>{d('last')}</dt><dd className="insight-time">{data.lastCompleted?<time dateTime={data.lastCompleted}><bdi>{datetime(locale,data.lastCompleted)} UTC</bdi></time>:d('none')}</dd></div></dl>
   <p className="phase-hint">{i('pairs')} {i('noAnonymized')}: {countFormat(locale,data.noAnonymized)} · {i('noExternal')}: {countFormat(locale,data.noExternal)}.</p>
   <nav className="business-nav insight-nav" aria-label={i('title')}><ul>
    {(['overview','suggested','confirmed'] as const).map(tab=><li key={tab}>{tabLink(tab)}</li>)}
    <li><details key={view} className="insight-more"><summary tabIndex={0} data-current={Boolean(currentExtra)} aria-label={currentExtra?`${w('more')}: ${tabName(currentExtra)}`:w('more')}>
     {currentExtra?tabName(currentExtra):w('more')}{currentExtra==='dismissed'&&<> · {countFormat(locale,data.dismissed)}</>}
    </summary><ul>{extraTabs.map(tab=><li key={tab}>{tabLink(tab)}</li>)}</ul></details></li>
   </ul></nav>
   {target?<section className="insight-stream"><Link className="text-link" href={url(org.id,{view})}>{d('back')}</Link>
    {data.target?<PairCard pair={data.target} locale={locale} org={org.id} manage={manage} open/>:<p role="status">{i('unavailable')}</p>}</section>:
    view==='history'?<History runs={data.runs} locale={locale}/>:view==='consent'?<ConsentPanel locale={locale} org={org} sources={data.sources} target={targetSale}/>:
    <>
     {(view==='overview'||view==='confirmed')&&<section className="insight-stream"><h3>{d('findings')}</h3><p className="phase-hint">{d('caution')} {i('recent')}</p>
      {data.findings.length?data.findings.slice(0,view==='overview'?4:undefined).map(f=><FindingRow key={f.id} finding={f} locale={locale} org={org.id}/>):<p>{w('noConfirmed')}</p>}
     </section>}
     <section className="insight-stream"><div className="insight-row-heading"><h3>{i(view==='overview'?'suggested':view)}</h3>
      {view==='overview'&&<Link className="text-link" href={url(org.id,{view:'suggested'})}>{d('awaiting')} · {countFormat(locale,data.suggested)}</Link>}</div>
      {data.pairs.length?data.pairs.slice(0,view==='overview'?5:undefined).map(p=><PairCard key={p.id} pair={p} locale={locale} org={org.id} manage={manage}/>):<p>{w(view==='confirmed'?'noConfirmed':view==='dismissed'?'noDismissed':'noQueue')}</p>}
     </section>
    </>}
   <section className="insight-run insight-row">
    <h3><LockKeyhole size={18} aria-hidden="true"/> {i('analyze')}</h3><p>{i('limit')}</p>
    {!manage?<p>{i('readOnly')}</p>:setup.status!=='ready'?<p role="status">{i(setup.status)}</p>:<>
     <p>{i('cost')}: <bdi>{new Intl.NumberFormat(locale,{style:'currency',currency:'USD',maximumFractionDigits:8}).format(Math.ceil(setup.maximum*1e8)/1e8)} USD</bdi></p>
     {data.eligible<2?<p>{i('empty')}</p>:<AnalysisForm ready={i('analyze')} running={i('running')}>
      <BusinessMeta locale={locale} org={org.id}/><input type="hidden" name="run" value={randomUUID()}/><input type="hidden" name="quote" value={setup.quote}/>
      <Check name="external-confirm" label={i('confirmRun')} required/>
     </AnalysisForm>}
    </>}
    <Link className="text-link" href={businessHref('recurring',org.id)}>{t('repeat')} <ArrowRight className="directional" size={15} aria-hidden="true"/></Link>
   </section>
  </>}
 </div>;
}
function ConsentPanel({locale,org,sources,target}:{locale:Locale;org:Organization;sources:InsightsOverview['sources'];target?:string}){
 const i=text(locale),d=labels(locale),t=textFor(locale),manage=managesBusiness(org.role);
 return <section className="insight-stream"><h3>{i('consent')}</h3><p>{i('privacy')}</p><p className="phase-hint">{i('author')} {i('recent')}</p>
  {!sources.length?<p>{presentationText(locale,'noConsentRows')}</p>:sources.map(row=><details className="insight-row insight-pair" key={row.id} open={target===row.id||undefined}>
   <summary><span className="insight-pair-title"><bdi>{row.description}</bdi><small>
    <bdi>{dateFormat(locale,row.date)}</bdi> · <bdi>{row.location}</bdi> · {d('recordedQuantity')}: <bdi>{row.quantity?formatDecimal(locale,row.quantity):d('none')}</bdi> · <bdi>{row.budget?formatDecimal(locale,row.budget,row.currency):d('none')}</bdi>
   </small></span><span className="tag">{row.consent?t('permissionGranted'):row.consentState==='revoked'?d('revoked'):t('permissionNotGranted')}</span></summary>
   <p className="phase-hint">{t('category')}: {t(row.category)} · {t('type')}: {t(row.kind)}</p>
   {row.consent&&<p>{i('purpose')}: {row.purpose&&facetText(locale,row.purpose)} · {i('feature')}: {row.feature&&facetText(locale,row.feature)}</p>}
   {!row.anonymized?<div><p>{i('noAnonymized')}</p>{(manage||(org.role==='contributor'&&row.own))&&
    <Link className="text-link" href={businessHref('missed-sales/new',org.id,{edit:row.id,back:'insights'})}>{t('editSale')}</Link>}</div>:org.role!=='viewer'&&(row.own||manage&&row.consent)?
    <form method="post" action="/api/wakaply/insight-consent" className="phase-form">
     <BusinessMeta locale={locale} org={org.id}/><input type="hidden" name="id" value={row.id}/><input type="hidden" name="revision" value={row.rev}/>
     <input type="hidden" name="op" value={row.consent?'revoke':'allow'}/>
     {!row.consent&&<><div className="form-grid"><Field name="purpose" label={i('purpose')}><option value="">{t('choose')}</option>
      {purposes.map(p=><option key={p} value={p}>{facetText(locale,p)}</option>)}</Field>
      <Field name="feature" label={i('feature')}>{features.map(f=><option key={f} value={f}>{facetText(locale,f)}</option>)}</Field></div>
      <Check name="external-consent" label={i('authority')} required/></>}
     <Button>{i(row.consent?'revoke':'allow')}</Button>
    </form>:null}
  </details>)}
 </section>;
}
