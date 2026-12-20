import {getTranslations,setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {ArrowRight,BriefcaseBusiness,ClipboardList,Fingerprint,GitMerge,Globe2,ScanSearch,SlidersHorizontal} from 'lucide-react';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {EvidenceMap} from '@/components/evidence-map';
import {DemandGeography} from '@/components/demand-geography';
import {HomeFeatured,type FeaturedItem} from '@/components/home-featured';
import {HomeDemandPreview,type PreviewScenario} from '@/components/home-demand-preview';
import {OutArrow} from '@/components/icons';
import {countryTiles} from '@/domain/report-intelligence';
import {geographyLabels} from '@/evidence/report-labels';
import {reportText} from '@/evidence/report-copy';
import {homeText,type HomeKey} from '@/home/copy';
import {countFormat,countryName,currencyFormat,dateFormat} from '@/services/explore';
import {messages} from '@/i18n/messages';
import {publicMetadata} from '@/i18n/site';

export async function generateMetadata({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params,safe=isLocale(locale)?locale:'en',t=messages(safe);
 return publicMetadata({locale:safe,path:`/${safe}`,title:'Wakaply · '+t.eyebrow,description:t.intro});
}

export default async function Home({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const t=await getTranslations({locale}),h=(key:HomeKey)=>homeText(locale,key);
 const reports=demoReports(locale),cold=reports[0];
 const collator=new Intl.Collator(locale);
 const regions=[...new Set(reports.map(report=>report.country))].map(code=>({code,label:countryName(locale,code)}))
  .sort((a,b)=>collator.compare(a.label,b.label)||(a.code<b.code?-1:a.code>b.code?1:0));
 const countryLabels=new Map(regions.map(region=>[region.code,region.label]));
 const mapTiles=countryTiles(reports,regions);
 const mapLinks=Object.fromEntries(['',...mapTiles.map(tile=>tile.code)].map(code=>[code,`/${locale}/discover${code?`?country=${code}`:''}`]));
 const featuredOrder=['shared-cold-storage','cargo-bike-repair','compact-drying-rack','quiet-study','tortilla-case','tool-drop','awning-kit','left-handed-kit','reusable-crates','shift-shuttle','document-scans','small-filter'];
 const orderedReports=[...featuredOrder.map(id=>reports.find(report=>report.id===id)!).filter(Boolean),...reports.filter(report=>!featuredOrder.includes(report.id))];
 const featured:FeaturedItem[]=orderedReports.map(report=>({
  id:report.id,title:report.title,category:report.category,categoryLabel:t(report.category),typeLabel:t(report.type),
  city:report.city,countryLabel:countryLabels.get(report.country)??countryName(locale,report.country),
  quote:report.evidence[0].text,evidenceCount:countFormat(locale,report.evidence.length),date:report.date,
  dateLabel:dateFormat(locale,report.date),reportLabel:t('report'),requestCountLabel:t('requestCount')
 }));
 const categoryOptions:{value:'all'|'food'|'mobility'|'home'|'work';label:string}[]=[
  {value:'all',label:t('all')},{value:'food',label:t('food')},{value:'mobility',label:t('mobility')},
  {value:'home',label:t('home')},{value:'work',label:t('work')}
 ];
 const reportById=(id:string)=>reports.find(report=>report.id===id)!;
 const scenarioNeeds={ 'shared-cold-storage':'needShared','cargo-bike-repair':'needCargo','compact-drying-rack':'needDrying' } as const;
 const scenarios:PreviewScenario[]=(['shared-cold-storage','cargo-bike-repair','compact-drying-rack'] as const).map(id=>{
  const report=reportById(id),budgets=report.evidence.flatMap(entry=>entry.budget?[entry.budget]:[]);
  return {id:report.id,title:report.title,need:h(scenarioNeeds[id]),city:report.city,
   countryLabel:countryLabels.get(report.country)??countryName(locale,report.country),
   statements:report.evidence.map(entry=>entry.text),
   budgetText:budgets.length?budgets.map(budget=>currencyFormat(locale,budget.currency,budget.amount)).join(' · '):reportText(locale,'missing'),
   report,href:`/discover/${report.id}`};
 });
 const steps=[
  {Icon:ClipboardList,title:h('stepCaptureTitle'),desc:t('discoverStep')},
  {Icon:GitMerge,title:h('stepConnectTitle'),desc:t('connectStep')},
  {Icon:SlidersHorizontal,title:h('stepEvaluateTitle'),desc:h('stepEvaluateDesc')},
  {Icon:ScanSearch,title:h('stepValidateTitle'),desc:t('validateDesc')}
 ];
 const sources=[
  {Icon:ClipboardList,title:h('sourceDirectTitle'),desc:h('sourceDirectDesc')},
  {Icon:BriefcaseBusiness,title:h('sourceBusinessTitle'),desc:h('sourceBusinessDesc')},
  {Icon:Globe2,title:h('sourceExternalTitle'),desc:h('sourceExternalDesc')}
 ];
 const audiences=[
  {title:h('audienceEntrepreneurs'),desc:h('audienceEntrepreneursDesc')},
  {title:h('audienceRetailers'),desc:h('audienceRetailersDesc')},
  {title:h('audienceService'),desc:h('audienceServiceDesc')},
  {title:h('audienceManufacturers'),desc:h('audienceManufacturersDesc')},
  {title:h('audienceResearchers'),desc:h('audienceResearchersDesc')},
  {title:h('audiencePeople'),desc:h('audiencePeopleDesc')}
 ];
 const privacyPoints=[h('privacyPoint1'),h('privacyPoint2'),h('privacyPoint3'),h('privacyPoint4'),h('privacyPoint5')];
 const faqs=[
  {q:h('faqQ1'),a:h('faqA1')},{q:h('faqQ2'),a:h('faqA2')},{q:h('faqQ3'),a:h('faqA3')},
  {q:h('faqQ4'),a:h('faqA4')},{q:h('faqQ5'),a:h('faqA5')},{q:h('faqQ6'),a:h('faqA6')},
  {q:h('faqQ7'),a:h('faqA7')},{q:h('faqQ8'),a:h('faqA8')},{q:h('faqQ9'),a:h('faqA9')}
 ];
 const filterReport=reportById('small-filter');
 return <>
  <section className="hero wrap">
   <div className="hero-copy"><p className="kicker marker">{t('eyebrow')}</p><h1>{t('headline')}</h1><p className="lede">{t('intro')}</p>
    <div className="actions"><Link href="/discover" className="button primary">{t('explore')}<ArrowRight className="directional" size={18} aria-hidden="true"/></Link>
     <Link href="/express-a-need" className="button secondary">{t('express')}</Link></div>
   </div>
   <div className="hero-figure"><EvidenceMap compact statements={cold.evidence.map(entry=>entry.text)} solution={cold.title}/>
    <Link href={`/discover/${cold.id}#evidence`} className="text-link figure-link">{t('follow')}<OutArrow/></Link></div>
  </section>

  <section className="section soft" id="featured">
   <div className="wrap"><div className="section-heading"><div><p className="kicker marker">{t('demo')}</p><h2>{t('featured')}</h2>
    <p className="section-lede">{h('featuredIntro')}</p></div><Link className="text-link" href="/discover">{t('explore')}<OutArrow/></Link></div>
    <HomeFeatured items={featured} categories={categoryOptions} filterLabel={t('category')}/></div>
  </section>

  <section className="section home-map-section" id="world">
   <div className="wrap"><p className="kicker marker">{t('demo')}</p>
    <DemandGeography locale={locale} tiles={mapTiles} labels={geographyLabels(locale,'examples')} selected="" links={mapLinks}
     heading={h('mapTitle')} description={h('mapDesc')}/>
    <div className="home-map-footer"><Link className="text-link" href="/discover">{t('explore')}<OutArrow/></Link></div></div>
  </section>

  <section className="section soft" id="how">
   <div className="wrap"><p className="kicker marker">{t('how')}</p><h2>{t('process')}</h2>
    <div className="process-grid home-process">{steps.map(({Icon,title,desc},index)=><article key={title}>
     <span className="process-index"><Icon size={23} aria-hidden="true"/>0{index+1}</span><h3>{title}</h3><p>{desc}</p></article>)}</div>
    <Link className="text-link" href="/how-it-works">{t('how')}<OutArrow/></Link></div>
  </section>

  <section className="section" id="preview">
   <div className="wrap"><p className="kicker marker">{t('demo')}</p><h2>{h('previewTitle')}</h2><p className="lede section-lede">{h('previewIntro')}</p>
    <HomeDemandPreview scenarios={scenarios} labels={{scenario:h('previewScenario'),statements:h('previewStatements'),need:h('previewNeed'),
     geography:h('previewGeography'),budget:h('previewBudget'),limitations:h('previewLimitations'),potential:h('previewPotential'),
     viewReport:h('previewViewReport'),evidenceLimit:h('previewEvidenceLimit')}}/></div>
  </section>

  <section className="section soft" id="sources">
   <div className="wrap"><p className="kicker marker">{t('how')}</p><h2>{h('sourcesTitle')}</h2><p className="lede section-lede">{h('sourcesIntro')}</p>
    <div className="source-grid">{sources.map(({Icon,title,desc})=><article key={title}><span className="source-icon"><Icon size={25} aria-hidden="true"/></span>
     <h3>{title}</h3><p>{desc}</p></article>)}</div></div>
  </section>

  <section className="section" id="business">
   <div className="wrap business-home">
    <div><p className="kicker marker">{t('missed')}</p><h2>{t('merchantTitle')}</h2><p className="lede">{t('merchantDesc')}</p>
     <Link className="text-link" href="/for-businesses">{t('business')}<OutArrow/></Link></div>
    <aside className="business-example"><p className="kicker">{h('businessExampleLabel')}</p>
     <h3>{filterReport.title}</h3><p className="place">{filterReport.city}, {countryLabels.get(filterReport.country)}</p>
     <ul>{filterReport.evidence.map((entry,index)=><li key={index}>“{entry.text}”</li>)}</ul>
     <dl><div><dt>{h('businessSignal')}</dt><dd>{countFormat(locale,filterReport.evidence.length)} · {t('requestCount')}</dd></div>
      <div><dt>{t('whatif')}</dt><dd>{h('businessDecision')}</dd></div></dl></aside>
   </div>
  </section>

  <section className="section soft" id="ai">
   <div className="wrap ai-home"><div><p className="kicker marker">{t('ai')}</p><h2>{h('aiTitle')}</h2><p className="lede">{h('aiIntro')}</p>
    <p className="phase-hint">{h('aiNote')}</p></div>
    <div className="ai-flow"><Fingerprint size={30} aria-hidden="true"/><ol>
     {(['aiStep1','aiStep2','aiStep3','aiStep4'] as const).map((key,index)=><li key={key}><span>0{index+1}</span><strong>{h(key)}</strong></li>)}
    </ol></div></div>
  </section>

  <section className="section" id="audiences">
   <div className="wrap"><p className="kicker marker">{t('how')}</p><h2>{h('audienceTitle')}</h2><p className="lede section-lede">{h('audienceIntro')}</p>
    <div className="audience-grid">{audiences.map((item,index)=><article key={item.title}
     className={index===0?'audience-lead':index===audiences.length-1?'audience-wide':undefined}>
     <span className="audience-number">0{index+1}</span><h3>{item.title}</h3><p>{item.desc}</p></article>)}</div></div>
  </section>

  <section className="section soft" id="privacy">
   <div className="wrap privacy-home"><div><p className="kicker marker">{t('transparent')}</p><h2>{t('transparent')}</h2><p className="lede">{t('transparentDesc')}</p></div>
    <ul>{privacyPoints.map(point=><li key={point}><span aria-hidden="true">✓</span>{point}</li>)}</ul></div>
  </section>

  <section className="section" id="faq">
   <div className="wrap faq-home"><p className="kicker marker">{t('how')}</p><h2>{h('faqTitle')}</h2>
    <div className="faq-list">{faqs.map(item=><details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}</div></div>
  </section>

  <section className="section soft" id="start">
   <div className="wrap home-final"><div><p className="kicker marker">{t('eyebrow')}</p><h2>{t('finalTitle')}</h2><p className="lede">{h('finalDesc')}</p></div>
    <div className="actions"><Link href="/discover" className="button primary">{t('explore')}<OutArrow/></Link>
     <Link href="/express-a-need" className="button secondary">{t('express')}</Link></div></div>
  </section>
 </>;
}
