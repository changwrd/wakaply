'use client';
import {useState} from 'react';
import {useLocale,useTranslations} from 'next-intl';
import {Search,SearchX} from 'lucide-react';
import {ReportCard} from '@/components/report-card';
import type {FictionalReport} from '@/domain/demand';
import {defaultFilters,searchReports,countFormat,type Filters} from '@/services/explore';
import {DemandGeography} from '@/components/demand-geography';
import {countryTiles} from '@/domain/report-intelligence';
import type {geographyLabels} from '@/evidence/report-labels';
export function Discover({reports,regions,initialCountry,geography}:{reports:FictionalReport[];regions:readonly {code:string;label:string}[];
 initialCountry:string;geography:ReturnType<typeof geographyLabels>}){
 const t=useTranslations(),locale=useLocale(),[f,set]=useState({...defaultFilters,location:initialCountry});
 const change=(key:keyof Filters,value:string)=>set(prev=>({...prev,[key]:value}));
 const labels=new Map(regions.map(({code,label})=>[code,label]));
 const results=searchReports(reports,f,r=>`${labels.get(r.country)??r.country} ${t(r.category)} ${t(r.type)}`);
 const visibleCountries=searchReports(reports,{...f,location:''},r=>`${labels.get(r.country)??r.country} ${t(r.category)} ${t(r.type)}`);
 return <section className="wrap page-section"><p className="kicker marker">{t('demo')}</p><h1>{t('explore')}</h1><p className="lede">{t('demoDesc')}</p>
 <div className="filter-panel"><div className="filter-search"><label htmlFor="search">{t('search')}</label><div className="search-box"><Search size={19} aria-hidden="true"/><input id="search" type="search" placeholder={t('searchHint')} value={f.query} onChange={e=>change('query',e.target.value)}/></div></div>
 <div className="filters"><label>{t('location')}<select value={f.location} onChange={e=>change('location',e.target.value)}><option value="">{t('all')}</option>{regions.map(({code,label})=><option key={code} value={code}>{label}</option>)}</select></label>
 <label>{t('category')}<select value={f.category} onChange={e=>change('category',e.target.value)}><option value="">{t('all')}</option>{(['food','mobility','home','work'] as const).map(c=><option key={c} value={c}>{t(c)}</option>)}</select></label>
 <label>{t('type')}<select value={f.type} onChange={e=>change('type',e.target.value)}><option value="">{t('all')}</option><option value="product">{t('product')}</option><option value="service">{t('service')}</option></select></label>
 <label>{t('sort')}<select value={f.sort} onChange={e=>change('sort',e.target.value)}><option value="newest">{t('newest')}</option><option value="signals">{t('signals')}</option></select></label></div></div>
 <DemandGeography locale={locale} tiles={countryTiles(visibleCountries,regions)} labels={geography} selected={f.location} onSelect={code=>change('location',code)}/>
 <div className="results-head"><p role="status">{t('results')}: <strong>{countFormat(locale,results.length)}</strong></p><button className="text-link" type="button" onClick={()=>set(defaultFilters)}>{t('clear')}</button></div>
 {results.length?<div className="report-grid">{results.map(r=><ReportCard key={r.id} report={r} countryLabel={labels.get(r.country)??r.country}/>)}</div>:<div className="empty"><SearchX size={32} aria-hidden="true"/><h2>{t('empty')}</h2><p>{t('emptyDesc')}</p><button className="button secondary" type="button" onClick={()=>set(defaultFilters)}>{t('clear')}</button></div>}</section>;
}
