import {Link} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {countryName,dateFormat} from '@/services/explore';
import {textFor} from './copy';
import {publicFeed,type Published} from './data';
import {authMode,identity} from './auth';
import {databaseConfigured,scoped} from './db';
import {FormMeta,Button} from './ui';
export function PublishedRows({rows,locale}:{rows:Published[];locale:Locale}){
 const t=textFor(locale);
 return <div className="public-rows">{rows.map(row=><article className="phase-row" key={row.id}><p className="kicker">{t(row.category)} · {t(row.kind)}</p>
  <h3 lang={row.original_language} dir="auto">{row.description}</h3><p>{row.location}, {countryName(locale,row.country)} · {dateFormat(locale,String(row.published_at))}</p>
  <Link className="text-link" prefetch={false} href={`/discover/public/${row.id}`}>{t('report')}</Link>
 </article>)}</div>;
}
export async function PublishedPreview({locale}:{locale:Locale}){
 if(!databaseConfigured())return null;
 const t=textFor(locale),feed=await publicFeed();
 return <section className="wrap phase-public-preview"><p className="kicker marker">{t('published')}</p><h2>{t('liveRequests')}</h2><p>{t('liveNote')}</p>
  {feed.failed?<p role="status">{t('unavailable')}</p>:feed.rows.length>0?<PublishedRows rows={feed.rows.slice(0,3)} locale={locale}/>:<p>{t('noEntries')}</p>}
  <Link className="text-link" prefetch={false} href="/discover/public">{t('liveRequests')}</Link></section>;
}
export async function Bookmark({locale,report,returnPath}:{locale:Locale;report:string;returnPath:string}){
 if(!authMode())return null;
 const user=await identity().catch(()=>null);const t=textFor(locale);
 if(!user)return <Link className="text-link" href={`/account/signin?${new URLSearchParams({returnTo:`/${locale}${returnPath}`})}`}>{t('signin')} · {t('bookmark')}</Link>;
 const saved=await scoped(user,q=>q('select report_key from wakaply.saved_reports where report_key=$1',report)).then(rows=>rows.length>0).catch(()=>false);
 return <form className="phase-bookmark" method="post" action="/api/wakaply/save-report"><FormMeta locale={locale} from="personal"/><input name="report" type="hidden" value={report}/><input name="reportPath" type="hidden" value={returnPath}/>
  {!saved&&<input name="wanted" type="hidden" value="on"/>}<Button>{t(saved?'del':'bookmark')}</Button></form>;
}
export function PersistentEntryLink({locale,business=false}:{locale:Locale;business?:boolean}){
 if(!authMode())return null;
 return <div className="wrap phase-entry"><Link className="button secondary" href={business?'/workspace/business':'/workspace/requests/new'}>{textFor(locale)(business?'team':'publicRecord')}</Link></div>;
}
