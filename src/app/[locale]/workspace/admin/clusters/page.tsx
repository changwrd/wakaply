import {notFound,redirect} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale,type Locale} from '@/i18n/locales';
import {messages} from '@/i18n/messages';
import {Link} from '@/i18n/routing';
import {textFor} from '@/phase2/copy';
import {Button,Check,Field,FormMeta,Note,RegionOptions,param,type Search} from '@/phase2/ui';
import {workspaceIdentity,workspaceIsAdmin,hasAssignedAdminRole} from '@/phase2/workspace-data';
import {mfaLink,workspaceDestination} from '@/phase2/workspace-return';
import {evidenceText} from '@/evidence/copy';
import {clusterText} from '@/evidence/cluster-copy';
import {clusterScope,clusterSetup,loadClusterWorkbench,readClusterProjectionQueue,readClusterPublication,type ClusterWorkbench} from '@/evidence/cluster-service';
import {publicEvidenceEnabled} from '@/evidence/data';
import {publicationText} from '@/evidence/publication-copy';
import {clusterProjection} from '@/evidence/cluster-engine';
import {facetText,insightText,presentationText} from '@/insights/copy';
import {formatDecimal} from '@/insights/summary';
import {countFormat} from '@/services/explore';
import {z} from 'zod';

export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
const pathname='/workspace/admin/clusters';
const pending=z.array(clusterProjection.extend({revision:z.uuid(),self:z.boolean()}));
const stateKey={missing:'missing',revoked:'revoked',approved:'approved',pending:'pending'} as const;
const audit={
 'cluster.consent_granted':['descriptors','pending'],'cluster.consent_revoked':['descriptors','revoked'],'cluster.projection_approved':['descriptors','approved'],
 'cluster.confirmed':['suggestions','confirmed'],'cluster.reopened':['suggestions','reopen'],'cluster.pair_rejected':['suggestions','reject'],
 'cluster.non_equivalent_reviewed':['suggestions','reviewed'],
 'cluster.group_created':['groups','pending'],'cluster.group_confirmed':['groups','confirmed'],'cluster.group_rejected':['groups','reject'],'cluster.group_reopened':['groups','reopen']
} as const;
const display=(locale:Locale,lang:Locale)=>new Intl.DisplayNames(locale,{type:'language'}).of(lang)??lang;
const scopeFallback=()=>{
 const now=new Date();
 return `${now.getUTCFullYear()}-${String(Math.floor(now.getUTCMonth()/3)*3+1).padStart(2,'0')}-01`;
};
function Descriptors({locale,value,language}:{locale:Locale;value:z.infer<typeof clusterProjection>;language?:Locale}){
 const m=messages(locale);
 const c=(k:Parameters<typeof clusterText>[1])=>clusterText(locale,k);
 return <dl className="cluster-spec">
  <div><dt>{m.category}</dt><dd>{value.category==='other'?evidenceText(locale,'general-supplies'):m[value.category]}</dd></div>
  <div><dt>{m.type}</dt><dd>{m[value.kind]}</dd></div>
  <div><dt>{c('purpose')}</dt><dd>{facetText(locale,value.purpose)}</dd></div>
  <div><dt>{c('requirement')}</dt><dd>{c(value.requirement)}</dd></div>
  {language&&<div><dt>{c('language')}</dt><dd>{display(locale,language)}</dd></div>}
 </dl>;
}
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const user=await workspaceIdentity(locale);
 const search=await searchParams;
 if(user?.aal==='aal1'&&!user.providers?.includes('test')&&await hasAssignedAdminRole(user)){
  const filters=new URLSearchParams({country:param(search,'country'),period:param(search,'period')});
  const target=workspaceDestination(`/${locale}${pathname}?${filters}`,locale)??`/${locale}${pathname}`;
  redirect(`/${locale}${mfaLink(target)}`);
 }
 const c=(k:Parameters<typeof clusterText>[1])=>clusterText(locale,k), t=textFor(locale),m=messages(locale);
 const i=(k:Parameters<typeof insightText>[1])=>insightText(locale,k);
 const header=<header className="cluster-header"><Link href="/workspace/admin" className="text-link">{t('admin')}</Link>
  <h1>{c('title')}</h1><p>{c('intro')}</p></header>;
 if(!user||!await workspaceIsAdmin(user))return <div className="wrap page-section phase-page cluster-page">{header}
  <p className="notice">{t('mfaRequired')}</p>{user&&<Link href="/workspace" className="button secondary">{t('personal')}</Link>}</div>;
 const raw=[param(search,'country').trim(),param(search,'period').trim()];
 const selected=clusterScope.safeParse(raw);
 const [country,period]=selected.success?selected.data:['',scopeFallback()];
 const setup=clusterSetup();
 const outcome=param(search,'run');
 const states={completed:'done',stale:'stale',budget:'budget',limited:'limited',unavailable:'unavailable',disabled:'disabled'} as const;
 const state=param(search,'state');
 const data=selected.success?await Promise.all([
  loadClusterWorkbench(user,country,period),readClusterProjectionQueue(user,country,period),readClusterPublication(user,country,period)
 ]).then(([desk,queue,publication])=>({desk,queue:pending.parse(queue),publication:new Map(publication.map(row=>[row.id,row]))})).catch(()=>null):null;
 const meta=<><FormMeta locale={locale} from="admin"/><input type="hidden" name="country" value={country}/>
  <input type="hidden" name="period" value={period}/><input type="hidden" name="returnTo" value={`/${locale}${pathname}?country=${country}&period=${period}`}/></>;
 const sourceMap=new Map(data?.desk.sources.map((row,index)=>[row.revision,{...row,number:index+1}]));
 const title=(row:ClusterWorkbench['sources'][number]&{number:number})=>`${countFormat(locale,row.number)} · ${evidenceText(locale,row.topic)} · ${display(locale,row.language)}`;
 return <div className="wrap page-section phase-page cluster-page">{header}
  <form className="cluster-filters" action={`/${locale}${pathname}`}>
   <Field name="country" label={c('country')} value={country}><RegionOptions locale={locale}/></Field>
   <Field name="period" label={c('period')} type="date" value={period}/>
   <Button>{m.search}</Button>
  </form>
  <Note locale={locale} state={state==='clusterIncomplete'?'':state}/>
  {state==='clusterIncomplete'&&<p className="notice" role="alert">{c('incomplete')}</p>}
  {Object.hasOwn(states,outcome)&&<p className="notice" role="status">{c(states[outcome as keyof typeof states])}</p>}
  {outcome==='failure'&&<Note locale={locale} state="unavailable"/>}
  {!data&&(selected.success?<Note locale={locale} state="unavailable"/>:raw.some(Boolean)?<Note locale={locale} state="invalid"/>:null)}
  {data&&<>
   <section aria-labelledby="cluster-evidence" className="cluster-section">
    <h2 id="cluster-evidence">{c('evidence')}</h2>
    {data.desk.sources.length===0?<p>{t('noEntries')}</p>:<ul className="cluster-source-list">
     {[...sourceMap.values()].map(row=><li key={row.revision}><strong>{title(row)}</strong><span>{c(stateKey[row.consent])}</span></li>)}
    </ul>}
   </section>
   <section aria-labelledby="cluster-projections" className="cluster-section">
    <h2 id="cluster-projections">{c('descriptors')}</h2>
    {data.queue.length===0?<p>{t('noEntries')}</p>:data.queue.map(row=><article key={row.revision} className="phase-row">
     <h3>{evidenceText(locale,row.topic)}</h3><Descriptors locale={locale} value={row} language={sourceMap.get(row.revision)?.language}/>
     {!row.self&&<form method="post" action="/api/wakaply/cluster-projection">{meta}
      <input type="hidden" name="id" value={row.revision}/><Button>{c('approve')}</Button>
     </form>}
    </article>)}
   </section>
   <section aria-labelledby="cluster-run" className="cluster-section">
    <h2 id="cluster-run">{c('run')}</h2><p>{i('limit')}</p>
    {setup.status!=='ready'&&<p className="notice">{c(setup.status)}</p>}
    <form method="post" action="/api/wakaply/cluster-run" className="phase-form">{meta}
     <fieldset className="cluster-filters"><legend>{c('target')}</legend>
      {(['A','B'] as const).map(side=><Field key={side} name={`target${side}`} label={presentationText(locale,side==='A'?'recordA':'recordB')} optional>
       <option value="">{t('choose')}</option>
       {[...sourceMap.values()].filter(row=>row.descriptor&&!row.self).map(row=><option key={row.revision} value={row.revision}>{title(row)}</option>)}
      </Field>)}
     </fieldset>
     <div className="actions"><button type="submit" name="method" value="exact" className="button secondary">{c('exact')}</button></div>
     {setup.status==='ready'&&<>
      <p>{c('cost')}: <bdi>{formatDecimal(locale,setup.maximum,'USD')}</bdi></p>
      <input type="hidden" name="quote" value={setup.quote}/><Check name="external-confirm" label={c('agree')}/>
      <div className="actions"><button type="submit" name="method" value="ai" className="button primary">{c('ai')}</button></div>
     </>}
    </form>
   </section>
   <section aria-labelledby="cluster-suggestions" className="cluster-section">
    <h2 id="cluster-suggestions">{c('suggestions')}</h2>
    {!data.desk.pairs.length&&<p>{t('noEntries')}</p>}
    {data.desk.pairs.map(pair=>{
     const status=pair.rejected?'rejected':pair.confirmed?'confirmed':pair.reviewed?'reviewed':'pending';
     const left=sourceMap.get(pair.left),right=sourceMap.get(pair.right);
     return <details key={pair.id} className="phase-row cluster-pair">
      <summary><strong>{pair.verdict==='equivalent'?c('equivalent'):i(pair.verdict==='related'?'related':'insufficient')}</strong>
       {' · '}{status==='rejected'?t('rejected'):c(status)}</summary>
      <p>{i(pair.method==='exact'?'exact':'assist')} · <bdi>{pair.profile}</bdi></p>
      <p>{pair.reason==='different_need'||pair.reason==='negation_conflict'||pair.reason==='specification_conflict'?i('insufficient'):c(pair.reason)}</p>
      <div className="cluster-comparison">{pair.projection.map((descriptor,index)=><div key={index}>
       <h3>{presentationText(locale,index?'recordB':'recordA')}</h3>
       <p>{evidenceText(locale,descriptor.topic)}</p><Descriptors locale={locale} value={descriptor} language={(index?right:left)?.language}/>
      </div>)}</div>
      {!left?.self&&!right?.self&&<form method="post" action="/api/wakaply/cluster-pair" className="actions">{meta}
       <input type="hidden" name="id" value={pair.id}/><input type="hidden" name="expected" value={status}/>
       {status==='pending'?<>
        <button className="button primary" type="submit" name="decision" value="confirm">
         {pair.verdict==='equivalent'?c('confirm'):i(pair.verdict==='related'?'markRelated':'flag')}
        </button>
        <button className="button secondary" type="submit" name="decision" value="reject">{t('reject')}</button>
       </>:<button className="button secondary" type="submit" name="decision" value="reopen">{i('reopen')}</button>}
      </form>}
     </details>;
    })}
   </section>
   <section aria-labelledby="cluster-groups" className="cluster-section">
    <h2 id="cluster-groups">{c('groups')}</h2><p>{c('threshold')}: {countFormat(locale,data.desk.threshold)}</p>
    <p>{c('groupHelp')}</p>
    {[...sourceMap.values()].filter(row=>row.descriptor&&!row.self).length>=3&&
     <form method="post" action="/api/wakaply/cluster-group-create" className="phase-form">{meta}
      <fieldset className="cluster-selection"><legend>{c('evidence')}</legend>
       {[...sourceMap.values()].filter(row=>row.descriptor&&!row.self).map(row=><label key={row.revision} className="phase-check">
        <input type="checkbox" name="member" value={row.revision}/>{title(row)}
       </label>)}
      </fieldset>
      <Check name="group-attestation" label={c('attest')} required/><Button>{c('prepare')}</Button>
     </form>}
    {!data.desk.groups.length&&<p>{t('noEntries')}</p>}
    {data.desk.groups.map(group=>{
     const status=data.publication.get(group.id);
     const reason=!publicEvidenceEnabled()&&status?.reason==='published'?'withheld':
      !publicEvidenceEnabled()&&status?.reason==='ready'?'disabled':status?.reason;
     const policy=(k:Parameters<typeof publicationText>[1])=>publicationText(locale,k);
     const e=(k:Parameters<typeof evidenceText>[1])=>evidenceText(locale,k);
     const groupMeta=<>{meta}<input type="hidden" name="id" value={group.id}/><input type="hidden" name="version" value={group.version}/></>;
     const proofTitle=(id:string)=>{const row=sourceMap.get(id);return row?title(row):c('evidence');};
     return <article key={group.id} className="phase-row">
     <h3>{group.state==='rejected'?t('rejected'):c(group.state)}</h3>
     {reason&&<p><strong>{e('aggregate')}:</strong> {reason==='ready'?e('ready'):reason==='published'?t('published'):
       reason==='disabled'?e('off'):reason==='stale'?c('stale'):policy(reason)}</p>}
     {reason==='ready'&&<form method="post" action="/api/wakaply/cluster-publish" className="phase-form">{groupMeta}
      <Check name="confirm-publication" label={e('publishConfirm')} required/><Button>{e('publish')}</Button>
     </form>}
     {status?.reopen&&<form method="post" action="/api/wakaply/cluster-publication-reopen" className="phase-form">{groupMeta}
      <Check name="confirm-withdrawal" label={policy('withdraw')} required/><Button>{i('reopen')}</Button>
     </form>}
     {reason==='published'&&Boolean(status?.proofs?.length)&&<details><summary>{policy('proofs')}</summary>
      {status?.proofs?.map(proof=><form key={proof.id} method="post" action="/api/wakaply/cluster-proof-reject" className="phase-form phase-row">
       {groupMeta}<input type="hidden" name="proof" value={proof.id}/>
       <p>{proofTitle(proof.left)} / {proofTitle(proof.right)}</p>
       <Check name="confirm-withdrawal" label={policy('withdraw')} required/><Button>{t('reject')}</Button>
      </form>)}
     </details>}
     {status?.statistics&&group.state==='confirmed'&&<>
      <p>{policy('missingBudget')}: {countFormat(locale,status.statistics.missingBudget)}</p>
      {status.statistics.budgets.map(b=><p key={`${b.currency}:${b.basis}`}>{e('median')}: <bdi>{formatDecimal(locale,b.median,b.currency)}</bdi>{' · '}{t(b.basis)}{' · '}{countFormat(locale,b.observations)}</p>)}
     </>}
     {!group.live?(reason!=='published'&&reason!=='withheld'&&reason!=='stale'&&<p>{c('stale')}</p>):<>
      <p>{c('contributors')}: {countFormat(locale,group.members.length)}</p>
      <div className="cluster-comparison">{group.members.map(id=>{const row=sourceMap.get(id);return row?.descriptor&&<div key={id}>
       <h4>{title(row)}</h4><Descriptors locale={locale} value={row.descriptor} language={row.language}/>
      </div>;})}</div>
      <p>{i('exact')}: {countFormat(locale,group.members.length*(group.members.length-1)/2-group.ai)}
       {group.ai>0&&<> · {i('assist')}: {countFormat(locale,group.ai)}</>}</p>
      {!group.members.some(id=>sourceMap.get(id)?.self)&&<form method="post" action="/api/wakaply/cluster-group-review" className="phase-form">{meta}
       <input type="hidden" name="id" value={group.id}/><input type="hidden" name="version" value={group.version}/>
       {group.state==='pending'&&<Check name="group-attestation" label={c('attest')}/>}
       <div className="actions">{group.state==='pending'?<>
        <button type="submit" className="button primary" name="decision" value="confirm">{c('confirm')}</button>
        <button type="submit" className="button secondary" name="decision" value="reject">{t('reject')}</button>
       </>:<button type="submit" className="button secondary" name="decision" value="reopen">{i('reopen')}</button>}</div>
      </form>}
     </>}
    </article>;})}
   </section>
   <section aria-labelledby="cluster-audit" className="cluster-section">
    <h2 id="cluster-audit">{t('audit')}</h2>
    {!data.desk.audit.length?<p>{t('noEntries')}</p>:<ol>{data.desk.audit.map((event,index)=>{
     const label=Object.hasOwn(audit,event.event)?audit[event.event as keyof typeof audit]:null;
     return <li key={`${event.at}-${index}`}>
     <time dateTime={event.at}>{new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(event.at))}</time>
     {' UTC · '}{label?<>{c(label[0])} · {label[1]==='reject'?t('rejected'):label[1]==='reopen'?i('reopen'):c(label[1])}</>:t('audit')}
    </li>;})}</ol>}
   </section>
  </>}
 </div>;
}
