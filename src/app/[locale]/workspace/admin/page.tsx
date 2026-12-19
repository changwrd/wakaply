import {notFound,redirect} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {dateFormat,countFormat,countryName} from '@/services/explore';
import {workspaceIdentity,hasAssignedAdminRole} from '@/phase2/workspace-data';
import {mfaLink} from '@/phase2/workspace-return';
import {scoped} from '@/phase2/db';
import {textFor,type P2Key} from '@/phase2/copy';
import {FormMeta,Field,ModeNote,Note,param,plain,type Search} from '@/phase2/ui';
import {EvidenceModeration} from '@/evidence/panels';
import {clusterText} from '@/evidence/cluster-copy';
import {externalText} from '@/external/copy';
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
const eventLabels:Record<string,P2Key>={'platform.role_changed':'role','moderation.approved':'approve','moderation.rejected':'reject','moderation.closed':'closeCase','moderation.flagged':'suspicious','organization.created':'createOrg','organization.member_changed':'members','organization.invitation_created':'invite','organization.invitation_accepted':'accept','organization.exported':'export','signal.fulfilled':'fulfilled','signal.withdrawn':'withdrawn','sale.withdrawn':'missed'};
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 if(!user)return <section className="wrap page-section phase-page"><h1>{t('admin')}</h1><ModeNote locale={locale}/></section>;
 if(user.aal==='aal1'&&!user.providers?.includes('test')&&await hasAssignedAdminRole(user))
  redirect(`/${locale}${mfaLink(`/${locale}/workspace/admin`)}`);
 const data=await scoped(user,async q=>{
  const [allowed]=await q<{ok:boolean}>('select wakaply.admin() as ok');if(!allowed.ok)return null;
  const [counts]=await q<{pending:string;published:string;users:string}>(`select (select count(*) from wakaply.moderation_cases where state='pending' and kind<>'aggregate')::text as pending,
   (select count(*) from wakaply.demand_signals where status='published' and visibility='public')::text as published,(select count(*) from wakaply.profiles)::text as users`);
  const queue=await q<{id:string;kind:string;description:string;country:string;signal_id:string;original_language:string}>(`select m.id,m.kind,d.description,d.country,m.signal_id,d.original_language
   from wakaply.moderation_cases m join wakaply.demand_signals d on d.id=m.signal_id where m.state='pending' and m.kind<>'aggregate' order by (m.kind='submission'),m.created_at limit 100`);
  const published=await q<{id:string;description:string}>("select id,description from wakaply.demand_signals where status='published' and visibility='public' order by published_at desc limit 40");
  const profiles=await q<{id:string;display_name:string;email:string;platform_admin:boolean;created_at:Date}>('select id,display_name,email,platform_admin,created_at from wakaply.profiles order by created_at desc limit 75');
  const audit=await q<{id:string;event:string;created_at:Date;subject_id:string;actor_id:string;meta:Record<string,unknown>}>('select id,event,created_at,subject_id,actor_id,meta from wakaply.audit_logs order by created_at desc limit 100');
  return {counts,queue,published,profiles,audit};
 }).catch(()=>undefined);
 const meta=<FormMeta locale={locale} from="admin"/>;
 return <section className="wrap page-section phase-page"><p className="kicker marker">Wakaply</p><h1>{t('admin')}</h1><Note locale={locale} state={param(search,'state')}/>
  {data===undefined?<Note locale={locale} state="unavailable"/>:data===null?<div className="form-box phase-form"><p>{t('mfaRequired')}</p><Link className="button secondary" href="/workspace">{t('personal')}</Link></div>:<>
   <section className="form-box phase-form"><h2>{t('overview')}</h2><dl className="phase-metrics">{([['moderation',data.counts.pending],['published',data.counts.published],['users',data.counts.users]] as const).map(([label,n])=><div key={label}><dt>{t(label)}</dt><dd>{countFormat(locale,Number(n))}</dd></div>)}</dl></section>
   <div className="actions"><Link className="button secondary" href="/workspace/admin/clusters">{clusterText(locale,'title')}</Link>
    <Link className="button secondary" href="/workspace/admin/external">{externalText(locale,'title')}</Link></div>
   <EvidenceModeration locale={locale} user={user} filter={param(search,'evidenceState')}/>
   <div className="phase-workdesk"><div className="phase-column"><section className="form-box phase-form"><h2>{t('moderation')}</h2>
    {!data.queue.length&&<p className="log-empty">{t('noEntries')}</p>}
    {data.queue.map(item=><article className="phase-row" key={item.id}><span className="tag">{t(item.kind as P2Key)}</span><h3 lang={item.original_language} dir="auto">{item.description}</h3><p>{countryName(locale,item.country)}</p>
     <form method="post" action="/api/wakaply/moderate" className="phase-form">{meta}<input type="hidden" name="id" value={item.id}/><Field name="reason" label={t('reasonReview')} max={500} minLength={3} area/>
      <div className="actions"><button className="button primary" name="decision" value={item.kind==='submission'?'approved':'closed'}>{t(item.kind==='submission'?'approve':'closeCase')}</button><button className="button secondary" name="decision" value="rejected">{t('reject')}</button></div>
     </form></article>)}
   </section><section className="form-box phase-form"><h2>{t('published')}</h2>{!data.published.length&&<p className="log-empty">{t('noEntries')}</p>}
    {data.published.map(row=><article key={row.id} className="phase-row"><h3>{row.description}</h3><form method="post" action="/api/wakaply/flag" className="actions">{meta}<input name="id" type="hidden" value={row.id}/><button name="kind" value="suspicious" className="text-link">{t('suspicious')}</button><button name="kind" value="duplicate" className="text-link">{t('duplicate')}</button></form></article>)}
   </section></div><div className="phase-column"><section className="form-box phase-form"><h2>{t('users')}</h2>{data.profiles.map(profile=><article className="phase-row" key={profile.id}><strong>{profile.display_name||profile.email}</strong>{profile.display_name&&<p>{profile.email}</p>}<p>{dateFormat(locale,String(profile.created_at))}{profile.platform_admin&&` · ${t('admin')}`}</p></article>)}</section>
   <section className="form-box phase-form"><h2>{t('audit')}</h2>{!data.audit.length&&<p className="log-empty">{t('noEntries')}</p>}
    {data.audit.map(event=><article className="phase-row" key={event.id}><h3>{t(eventLabels[event.event]??'audit')}</h3><p>{dateFormat(locale,String(event.created_at))} · <bdi>{event.actor_id?.slice(0,8)||'—'} / {event.subject_id?.slice(0,8)||'—'}</bdi></p>{event.meta.reason!==undefined&&<p>{plain(event.meta.reason)}</p>}</article>)}
   </section></div></div></>}
 </section>;
}
