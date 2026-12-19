'use client';
import {useState} from 'react';
import {useLocale,useTranslations} from 'next-intl';
import type {FictionalReport} from '@/domain/demand';
import {scenarioPrice} from '@/domain/report-intelligence';
import {formatDecimal} from '@/insights/summary';
import {reportText} from '@/evidence/report-copy';
import type {Locale} from '@/i18n/locales';
export function Simulator({report}:{report:FictionalReport}){
 const t=useTranslations(),locale=useLocale() as Locale;
 const [price,setPrice]=useState(''),[offer,setOffer]=useState<'single'|'bundle'>('single');
 const [handoff,setHandoff]=useState('pickup');
 const units=offer==='bundle'?3:1;
 const digits=new Intl.NumberFormat(locale,{style:'currency',currency:report.currency}).resolvedOptions().maximumFractionDigits??2;
 const result=scenarioPrice(price,units,digits),invalid=price.trim()!==''&&result===null;
 return <div className="simulator"><div><p className="kicker marker">{t('assumptions')}</p><label>{t('offer')}<select value={offer} onChange={e=>setOffer(e.target.value==='bundle'?'bundle':'single')}><option value="single">{t('single')}</option><option value="bundle">{t('bundle')}</option></select></label>
 <label>{t('handoff')}<select value={handoff} onChange={e=>setHandoff(e.target.value)}><option value="pickup">{t('pickup')}</option><option value="delivery">{t('delivery')}</option></select></label>
 <label htmlFor="price">{t('proposed')} ({report.currency})</label><input id="price" type="text" inputMode="decimal" maxLength={15} value={price} onChange={e=>setPrice(e.target.value)} aria-invalid={invalid} aria-describedby={invalid?'price-error':undefined}/>{invalid&&<p id="price-error" className="error-text">{t('positive')}</p>}
 <div className="output" aria-live="polite"><span>{t('perUnit')}</span><output htmlFor="price">{result===null?'—':formatDecimal(locale,result.decimal,report.currency)}</output></div>
 {result?.rounded&&<p className="phase-hint">{reportText(locale,'rounded')}</p>}</div>
 <aside><p className="kicker">{reportText(locale,'formula')}</p>{result&&<p><bdi>{price} ÷ {new Intl.NumberFormat(locale).format(units)}</bdi></p>}
 <p>{t('forecast')}</p><a className="text-link" href="#report-budget">{t('observed')}</a>{handoff==='delivery'&&<p>{t('handoffNote')}</p>}</aside></div>;
}
