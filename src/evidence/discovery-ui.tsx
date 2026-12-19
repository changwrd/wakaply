import {Link} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {textFor} from '@/phase2/copy';
import {Field,Button} from '@/phase2/ui';
import {countryName,countFormat,dateFormat} from '@/services/explore';
import {evidenceText} from './copy';
import {discoveryText} from './discovery-copy';
import {categoryLabel,kindLabel,filterPublishedFindings,periodLabel,coverageLabel,budgetBandLabel,calculationLabel,periodOptions,topicMeta,type PublishedFilters,type PublishedDemand} from './discovery';
import type {PublicFinding} from './model';

const categoryValues=['food','mobility','home','work','other'] as const;
const kindValues=['product','item','service'] as const;
function queryString(filters:PublishedFilters,overrides:Partial<PublishedFilters>={}){
 const value={...filters,...overrides},params=new URLSearchParams({view:'published'});
 if(value.q)params.set('q',value.q);if(value.country)params.set('country',value.country);
 if(value.category)params.set('category',value.category);if(value.kind)params.set('kind',value.kind);
 if(value.period)params.set('period',value.period);if(value.sort!=='recent')params.set('sort',value.sort);
 return `/discover?${params.toString()}`;
}
function activeFilters(locale:Locale,filters:PublishedFilters,findings:readonly PublicFinding[]){
 const t=textFor(locale),d=(key:Parameters<typeof discoveryText>[1])=>discoveryText(locale,key);
 const active:{key:keyof PublishedFilters;label:string;href:string}[]=[];
 if(filters.q)active.push({key:'q',label:`${t('search')}: ${filters.q}`,href:queryString(filters,{q:''})});
 if(filters.country)active.push({key:'country',label:`${t('country')}: ${countryName(locale,filters.country)}`,href:queryString(filters,{country:''})});
 if(filters.category)active.push({key:'category',label:`${t('category')}: ${categoryLabel(locale,filters.category as typeof categoryValues[number])}`,href:queryString(filters,{category:''})});
 if(filters.kind)active.push({key:'kind',label:`${t('type')}: ${kindLabel(locale,filters.kind as typeof kindValues[number])}`,href:queryString(filters,{kind:''})});
 if(filters.period){
  const sample=findings.find(finding=>finding.windowStart===filters.period);
  active.push({key:'period',label:`${d('period')}: ${sample?periodLabel(locale,sample):filters.period}`,href:queryString(filters,{period:''})});
 }
 return active;
}
export function DiscoveryNav({locale,view}:{locale:Locale;view:'published'|'examples'}){
 const d=(key:Parameters<typeof discoveryText>[1])=>discoveryText(locale,key);
 return <nav className="demand-switch" aria-label={d('publishedDemand')}>
  <Link href="/discover" aria-current={view==='examples'?'page':undefined}>{d('exploreExamples')}</Link>
  <Link href="/discover?view=published" aria-current={view==='published'?'page':undefined}>{d('publishedDemand')}</Link>
 </nav>;
}
export function PublishedDemandExplorer({locale,data,filters}:{locale:Locale;data:PublishedDemand;filters:PublishedFilters}){
 const t=textFor(locale),d=(key:Parameters<typeof discoveryText>[1])=>discoveryText(locale,key),e=(key:Parameters<typeof evidenceText>[1])=>evidenceText(locale,key);
 const countries=[...new Set(data.findings.map(finding=>finding.country))].sort((a,b)=>countryName(locale,a).localeCompare(countryName(locale,b),locale));
 const periods=periodOptions(data.findings);
 const results=filterPublishedFindings(data.findings,filters,locale);
 const active=activeFilters(locale,filters,data.findings);
 const hasFilters=Boolean(filters.q||filters.country||filters.category||filters.kind||filters.period);
 const clearHref=queryString({q:'',country:'',category:'',kind:'',period:'',sort:filters.sort});
 return <section className="wrap page-section demand-discovery">
  <header className="demand-header"><p className="kicker marker">{d('publishedBadge')}</p><h1>{d('publishedDemand')}</h1><p className="lede">{d('publishedIntro')}</p></header>
  {data.failed&&<p className="notice" role="alert">{t('unavailable')}</p>}
  {!data.failed&&!data.findings.length&&<div className="empty demand-empty"><h2>{d('publishedEmpty')}</h2><p>{d('publishedEmptyDesc')}</p>
   <Link className="button primary" href="/discover">{d('exploreExamplesCta')}</Link>
   <Link className="text-link" href="/discover/public">{d('individualPublic')}</Link></div>}
  {!data.failed&&data.findings.length>0&&<>
   <form className="filter-panel demand-filters" method="get" action={`/${locale}/discover`}>
    <input type="hidden" name="view" value="published"/>
    <Field name="q" type="search" label={t('search')} value={filters.q} optional max={100}/>
    <Field name="country" label={t('country')} value={filters.country} optional><option value="">{t('all')}</option>{countries.map(code=><option key={code} value={code}>{countryName(locale,code)}</option>)}</Field>
    <Field name="category" label={t('category')} value={filters.category} optional><option value="">{d('allCategories')}</option>{categoryValues.map(value=><option key={value} value={value}>{categoryLabel(locale,value)}</option>)}</Field>
    <Field name="kind" label={t('type')} value={filters.kind} optional><option value="">{d('allTypes')}</option>{kindValues.map(value=><option key={value} value={value}>{kindLabel(locale,value)}</option>)}</Field>
    <Field name="period" label={d('period')} value={filters.period} optional><option value="">{d('allPeriods')}</option>{periods.map(period=>{const sample=data.findings.find(finding=>finding.windowStart===period);return sample&&<option key={period} value={period}>{periodLabel(locale,sample)}</option>;})}</Field>
    <Field name="sort" label={t('sort')} value={filters.sort}><option value="recent">{d('sortRecent')}</option><option value="oldest">{d('sortOldest')}</option><option value="coverage">{d('sortCoverage')}</option></Field>
    <div className="actions"><Button primary>{d('apply')}</Button></div>
   </form>
   {active.length>0&&<div className="demand-active"><strong>{d('activeFilters')}:</strong><ul>{active.map(item=><li key={item.key}><Link href={item.href} aria-label={`${t('clear')}: ${item.label}`}>{item.label} ×</Link></li>)}</ul><Link className="text-link" href={clearHref}>{t('clear')}</Link></div>}
   <div className="results-head"><p role="status">{t('results')}: <strong>{countFormat(locale,results.length)}</strong></p>{hasFilters&&<Link className="text-link" href={clearHref}>{t('clear')}</Link>}</div>
   {results.length?<div className="demand-grid">{results.map(finding=><article key={finding.id} className="demand-card">
    <p className="kicker">{categoryLabel(locale,topicMeta[finding.topic].category)} · {kindLabel(locale,topicMeta[finding.topic].kind)}</p>
    <h2>{e(finding.topic)}</h2><p className="place">{countryName(locale,finding.country)} · {periodLabel(locale,finding)}</p>
    <dl className="demand-facts">
     <div><dt>{d('contributors')}</dt><dd>{coverageLabel(locale,finding)}</dd></div>
     <div><dt>{d('budgetBand')}</dt><dd>{budgetBandLabel(locale,finding)??t('noBudget')}</dd></div>
     <div><dt>{d('method')}</dt><dd>{calculationLabel(locale,finding)}</dd></div>
     <div><dt>{d('reviewedOn')}</dt><dd><time dateTime={finding.reviewedOn}>{dateFormat(locale,finding.reviewedOn)}</time></dd></div>
    </dl>
    <p className="demand-limitation">{d('limitationStated')}</p>
    <Link className="text-link" href={`/discover/published/${finding.id}`}>{d('viewFinding')} →</Link>
   </article>)}</div>:<div className="empty demand-empty"><h2>{d('noFiltered')}</h2><p>{d('noFilteredDesc')}</p><Link className="button secondary" href={clearHref}>{t('clear')}</Link></div>}
   <p className="phase-hint demand-privacy">{d('privacyNote')}</p>
   <Link className="text-link" href="/discover/public">{d('individualPublic')}</Link>
  </>}
 </section>;
}
export function PublishedFindingReport({locale,finding}:{locale:Locale;finding:PublicFinding}){
 const t=textFor(locale),d=(key:Parameters<typeof discoveryText>[1])=>discoveryText(locale,key),e=(key:Parameters<typeof evidenceText>[1])=>evidenceText(locale,key);
 return <article className="wrap page-section demand-report">
  <Link className="text-link" href="/discover?view=published">{d('backToPublished')}</Link>
  <header className="demand-header"><p className="kicker marker">{d('publishedBadge')} · {categoryLabel(locale,topicMeta[finding.topic].category)} · {kindLabel(locale,topicMeta[finding.topic].kind)}</p><h1>{e(finding.topic)}</h1><p className="lede">{countryName(locale,finding.country)} · {periodLabel(locale,finding)}</p></header>
  <dl className="demand-report-facts">
   <div><dt>{d('contributors')}</dt><dd>{coverageLabel(locale,finding)}</dd></div>
   <div><dt>{d('budgetBand')}</dt><dd>{budgetBandLabel(locale,finding)??t('noBudget')}</dd></div>
   <div><dt>{d('reviewedOn')}</dt><dd><time dateTime={finding.reviewedOn}>{dateFormat(locale,finding.reviewedOn)}</time></dd></div>
   <div><dt>{d('method')}</dt><dd>{calculationLabel(locale,finding)}</dd></div>
   <div><dt>{t('source')}</dt><dd>{d('firstParty')}</dd></div>
  </dl>
  <section className="form-box phase-form"><h2>{t('limitations')}</h2><p>{d('limitationStated')}</p><p className="phase-hint">{d('privacyNote')}</p></section>
 </article>;
}
