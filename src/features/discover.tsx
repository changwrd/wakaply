'use client';
import {useState} from 'react';
import {useLocale,useTranslations} from 'next-intl';
import {Search,SearchX} from 'lucide-react';
import {ReportCard} from '@/components/report-card';
import type {FictionalReport} from '@/domain/demand';
import {defaultFilters,searchReports,countryName,countFormat,type Filters} from '@/services/explore';
export function Discover({reports}:{reports:FictionalReport[]}){
 const t=useTranslations(),locale=useLocale(),[f,set]=useState(defaultFilters);
 const change=(key:keyof Filters,value:string)=>set(prev=>({...prev,[key]:value}));
 const regions=[...new Set(reports.map(r=>r.country))].sort((a,b)=>countryName(locale,a).localeCompare(countryName(locale,b),locale));
 const results=searchReports(reports,f,r=>`${countryName(locale,r.country)} ${t(r.category)} ${t(r.type)}`);
 return <section className="wrap page-section"><p className="kicker marker">{t('demo')}</p><h1>{t('explore')}</h1><p className="lede">{t('demoDesc')}</p>
 <div className="filter-panel"><div className="filter-search"><label htmlFor="search">{t('search')}</label><div className="search-box"><Search size={19} aria-hidden="true"/><input id="search" type="search" placeholder={t('searchHint')} value={f.query} onChange={e=>change('query',e.target.value)}/></div></div>
 <div className="filters"><label>{t('location')}<select value={f.location} onChange={e=>change('location',e.target.value)}><option value="">{t('all')}</option>{regions.map(c=><option key={c} value={c}>{countryName(locale,c)}</option>)}</select></label>
 <label>{t('category')}<select value={f.category} onChange={e=>change('category',e.target.value)}><option value="">{t('all')}</option>{(['food','mobility','home','work'] as const).map(c=><option key={c} value={c}>{t(c)}</option>)}</select></label>
 <label>{t('type')}<select value={f.type} onChange={e=>change('type',e.target.value)}><option value="">{t('all')}</option><option value="product">{t('product')}</option><option value="service">{t('service')}</option></select></label>
 <label>{t('sort')}<select value={f.sort} onChange={e=>change('sort',e.target.value)}><option value="newest">{t('newest')}</option><option value="signals">{t('signals')}</option></select></label></div></div>
 <div className="results-head"><p role="status">{t('results')}: <strong>{countFormat(locale,results.length)}</strong></p><button className="text-link" type="button" onClick={()=>set(defaultFilters)}>{t('clear')}</button></div>
 {results.length?<div className="report-grid">{results.map(r=><ReportCard key={r.id} report={r}/>)}</div>:<div className="empty"><SearchX size={32} aria-hidden="true"/><h2>{t('empty')}</h2><p>{t('emptyDesc')}</p><button className="button secondary" type="button" onClick={()=>set(defaultFilters)}>{t('clear')}</button></div>}</section>;
}