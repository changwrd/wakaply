import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {publicFeed} from '@/phase2/data';
import {PublishedRows} from '@/phase2/public-ui';
import {textFor} from '@/phase2/copy';
import {categories,kinds} from '@/phase2/rules';
import {param,Field,Button,RegionOptions,type Search} from '@/phase2/ui';
import {publicMetadata} from '@/i18n/site';
export const dynamic='force-dynamic';
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params,safe=isLocale(locale)?locale:'en',t=textFor(safe);
 return publicMetadata({locale:safe,path:`/${safe}/discover/public`,title:`${t('liveRequests')} · Wakaply`,description:t('liveNote')});
}
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams;
 const filters={q:param(search,'q').trim().slice(0,100),country:param(search,'country').trim(),category:param(search,'category').trim(),kind:param(search,'kind').trim(),order:param(search,'order').trim()};
 const feed=await publicFeed(filters);
 return <section className="wrap page-section phase-page"><Link className="text-link" href="/discover">{t('demo')}</Link><h1>{t('liveRequests')}</h1><p className="lede">{t('liveNote')}</p>
  <form className="filter-panel phase-filters" method="get"><Field name="q" type="search" label={t('search')} optional value={filters.q} max={100}/>
   <Field name="country" label={t('country')} optional value={filters.country}><RegionOptions locale={locale} all/></Field>
   <Field name="category" label={t('category')} optional value={filters.category}><option value="">{t('all')}</option>{categories.map(v=><option value={v} key={v}>{t(v)}</option>)}</Field>
   <Field name="kind" label={t('type')} optional value={filters.kind}><option value="">{t('all')}</option>{kinds.map(v=><option value={v} key={v}>{t(v)}</option>)}</Field>
   <Button>{t('search')}</Button>
  </form>{feed.failed?<p className="notice" role="alert">{t('unavailable')}</p>:feed.rows.length===0?<p className="log-empty">{t('empty')}</p>:<PublishedRows locale={locale} rows={feed.rows}/>}</section>;
}
