import {notFound} from 'next/navigation';
import {getTranslations,setRequestLocale} from 'next-intl/server';
import {MapPin, ArrowLeft, CircleHelp} from 'lucide-react';
import {Link} from '@/i18n/routing';
import {isLocale,direction} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {counterEvidence} from '@/demo/counter-evidence';
import {EvidenceMap} from '@/components/evidence-map';
import {Simulator} from '@/features/simulator';
import {Bookmark} from '@/phase2/public-ui';
import {countryName,currencyFormat,countFormat,dateFormat} from '@/services/explore';
import {reportText} from '@/evidence/report-copy';
import {ExampleBudget,Interpretation} from '@/evidence/report-panels';
import {messages} from '@/i18n/messages';
import {publicMetadata} from '@/i18n/site';
export const generateStaticParams=()=>demoReports('en').map(({id})=>({id}));
export async function generateMetadata({params}:{params:Promise<{locale:string;id:string}>}){
 const {locale,id}=await params,safe=isLocale(locale)?locale:'en',report=demoReports(safe).find(item=>item.id===id);
 if(!report)return {};
 return publicMetadata({locale:safe,path:`/${safe}/discover/${id}`,title:`${report.title} · Wakaply`,description:messages(safe).demoDesc});
}
export default async function Page({params}:{params:Promise<{locale:string;id:string}>}){
 const {locale,id}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const r=demoReports(locale).find(r=>r.id===id);if(!r)notFound();const t=await getTranslations({locale});
 const counter=counterEvidence(id,locale),number=new Intl.NumberFormat(locale,{minimumIntegerDigits:2});
 const sections=[['overview','discover'],['evidence','connect'],['what-if','whatif']] as const;
 const rText=(key:Parameters<typeof reportText>[1])=>reportText(locale,key);
 return <article className="wrap page-section report-page intelligence-report"><Link href="/discover" className="text-link"><ArrowLeft size={16} className="directional" aria-hidden="true"/>{t('explore')}</Link>
 <div className="report-header"><p className="kicker marker">{t('demo')} · {t(r.category)} · {t(r.type)}</p><h1>{r.title}</h1><p className="place"><MapPin size={17} aria-hidden="true"/>{r.city}, {countryName(locale,r.country)} <span>·</span> <time dateTime={r.date}>{dateFormat(locale,r.date)}</time></p><p className="lede">{t('demoDesc')}</p></div>
 <Bookmark locale={locale} report={`demo:${id}`} returnPath={`/discover/${id}`}/> <nav className="section-nav" aria-label={t('report')}>{sections.map(([id,label],i)=><a key={id} href={`#${id}`}><span>{number.format(i+1)}</span>{t(label)}</a>)}
 <a href="#report-budget">{rText('budget')}</a><a href="#report-interpretation">{rText('interpretation')}</a></nav>
 <section id="overview" className="report-section"><p className="kicker marker">{number.format(1)}</p><h2>{t('discover')}</h2><div className="report-overview"><div><h3>{t('needStep')}</h3><p>“{r.evidence[0].text}”</p><h3>{t('potential')}</h3><p>{r.title}</p></div><div><h3>{t('supply')}</h3><p>{t(r.id==='shared-cold-storage'?'coldSupply':'unknownSupply')}</p><h3>{countFormat(locale,r.evidence.length)} · {t('requestCount')}</h3></div></div></section>
 <section id="evidence" className="report-section"><p className="kicker marker">{number.format(2)}</p><h2>{t('connect')}</h2><EvidenceMap statements={r.evidence.map(e=>e.text)} solution={r.title}/><div className="evidence-list">{r.evidence.map((e,i)=><article key={i}><span className="kicker">{t('requests')} · {countFormat(locale,i+1)}</span><blockquote>“{e.text}”</blockquote>{e.budget&&<p>{t('budget')}: {currencyFormat(locale,e.budget.currency,e.budget.amount)}</p>}<details><summary>{t('original')}</summary><p lang={e.originalLocale} dir={direction(e.originalLocale)}>{e.original}</p></details></article>)}</div>
 <details className="challenge"><summary><CircleHelp size={20} aria-hidden="true"/>{t('challenge')}</summary><div><h3>{t('limitations')}</h3><p>{t('limitationsDesc')}</p><h3>{t('alternative')}</h3><p>{t('alternativeDesc')}</p><h3>{t('counter')}</h3>{counter?<><span>{t('demo')}</span><blockquote>{counter}</blockquote></>:<p>{t('counterDesc')}</p>}</div></details></section>
 <ExampleBudget locale={locale} report={r}/>
 <section id="what-if" className="report-section"><p className="kicker marker">{number.format(3)}</p><h2>{t('whatif')}</h2><Simulator report={r}/></section>
 <Interpretation locale={locale} fictional/><Link className="button secondary report-next" href={`/discover?country=${encodeURIComponent(r.country)}`}>{rText('browseCountry')}</Link>
 </article>;
}
