import {getTranslations,setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {ArrowRight,ClipboardList,Fingerprint,ScanSearch,GitMerge,SlidersHorizontal} from 'lucide-react';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {EvidenceMap} from '@/components/evidence-map';
import {ReportCard} from '@/components/report-card';
import {OutArrow} from '@/components/icons';
export default async function Home({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const t=await getTranslations({locale}),reports=demoReports(locale),cold=reports[0];
 return <><section className="hero wrap"><div className="hero-copy"><p className="kicker marker">{t('eyebrow')}</p><h1>{t('headline')}</h1><p className="lede">{t('intro')}</p><div className="actions"><Link href="/discover" className="button primary">{t('explore')}<ArrowRight className="directional" size={18} aria-hidden="true"/></Link><Link href="/express-a-need" className="button secondary">{t('express')}</Link></div></div><div className="hero-figure"><EvidenceMap compact statements={cold.evidence.map(e=>e.text)} solution={cold.title}/><Link href={`/discover/${cold.id}#evidence`} className="text-link figure-link">{t('follow')}<OutArrow/></Link></div></section>
 <section className="section soft"><div className="wrap"><div className="section-heading"><div><p className="kicker marker">{t('demo')}</p><h2>{t('featured')}</h2></div><Link className="text-link" href="/discover">{t('explore')}<OutArrow/></Link></div><div className="report-grid">{[reports[0],reports[1],reports[3]].map(r=><ReportCard key={r.id} report={r}/>)}</div></div></section>
 <section className="section wrap"><p className="kicker marker">{t('how')}</p><h2>{t('process')}</h2><div className="process-grid">{([[ScanSearch,'discover','discoverStep'],[GitMerge,'connect','connectStep'],[SlidersHorizontal,'whatif','whatifStep']] as const).map(([Icon,title,desc],i)=><article key={title}><span className="process-index"><Icon size={23} aria-hidden="true"/>0{i+1}</span><h3>{t(title)}</h3><p>{t(desc)}</p></article>)}</div><Link className="text-link" href="/how-it-works">{t('how')}<OutArrow/></Link></section>
 <section className="section soft"><div className="wrap editorial"><article><ClipboardList size={30} aria-hidden="true"/><p className="kicker">{t('missed')}</p><h2>{t('merchantTitle')}</h2><p>{t('merchantDesc')}</p><Link className="text-link" href="/for-businesses">{t('business')}<OutArrow/></Link></article><article><Fingerprint size={30} aria-hidden="true"/><h2>{t('transparent')}</h2><p>{t('transparentDesc')}</p><Link className="text-link" href={`/discover/${cold.id}#evidence`}>{t('follow')}<OutArrow/></Link></article></div></section>
 <section className="section wrap final-cta"><h2>{t('finalTitle')}</h2><div className="actions"><Link href="/discover" className="button primary">{t('explore')}<OutArrow/></Link><Link href="/express-a-need" className="button secondary">{t('express')}</Link></div></section></>;
}