import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {countFormat,countryName,currencyFormat,dateFormat} from '@/services/explore';
import {publicFeed} from '@/phase2/data';
import {Bookmark} from '@/phase2/public-ui';
import {textFor} from '@/phase2/copy';
import {Note,param,type Search} from '@/phase2/ui';
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
export default async function Page({params,searchParams}:{params:Promise<{locale:string;id:string}>;searchParams:Promise<Search>}){
 const {locale,id}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),feed=await publicFeed({id});
 if(feed.failed)return <section className="wrap page-section phase-page"><h1>{t('liveRequests')}</h1><Note locale={locale} state="unavailable"/></section>;
 const [row]=feed.rows;if(!row)notFound();const search=await searchParams;
 return <article className="wrap page-section phase-page phase-account"><Link className="text-link" prefetch={false} href="/discover/public">{t('liveRequests')}</Link>
 <p className="kicker marker">{t('published')} · {t(row.category)} · {t(row.kind)}</p>
 <h1 lang={row.original_language} dir="auto">{row.description}</h1><p>{row.location}, {countryName(locale,row.country)} · {dateFormat(locale,String(row.published_at))}</p>
 <Note locale={locale} state={param(search,'state')}/><p className="notice">{t('liveNote')}</p>
 <div className="form-box phase-form"><p>{t('source')}: {t('direct')}</p>{row.quantity!==null&&<p>{t('quantity')}: {countFormat(locale,Number(row.quantity))}</p>}
 <p>{t('budget')}: {row.budget===null?t('noBudget'):`${currencyFormat(locale,row.currency,Number(row.budget))} · ${t(row.budget_unit)}`}</p></div>
 <Bookmark locale={locale} report={`public:${id}`} returnPath={`/discover/public/${id}`}/></article>;
}