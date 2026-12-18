'use client';
import {useState} from 'react';
import {useLocale,useTranslations} from 'next-intl';
import type {FictionalReport} from '@/domain/demand';
import {unitPrice,currencyFormat} from '@/services/explore';
export function Simulator({report}:{report:FictionalReport}){
 const t=useTranslations(),locale=useLocale();const budget=report.evidence.find(e=>e.budget)?.budget;
 const [price,setPrice]=useState(''),[offer,setOffer]=useState<'single'|'bundle'>('single');
 const [handoff,setHandoff]=useState('pickup');
 const result=unitPrice(price,offer),invalid=price.trim()!==''&&result===null;
 return <div className="simulator"><div><p className="kicker marker">{t('assumptions')}</p><label>{t('offer')}<select value={offer} onChange={e=>setOffer(e.target.value==='bundle'?'bundle':'single')}><option value="single">{t('single')}</option><option value="bundle">{t('bundle')}</option></select></label>
 <label>{t('handoff')}<select value={handoff} onChange={e=>setHandoff(e.target.value)}><option value="pickup">{t('pickup')}</option><option value="delivery">{t('delivery')}</option></select></label>
 <label htmlFor="price">{t('proposed')} ({report.currency})</label><input id="price" type="text" inputMode="decimal" maxLength={15} value={price} onChange={e=>setPrice(e.target.value)} aria-invalid={invalid} aria-describedby={invalid?'price-error':undefined}/>{invalid&&<p id="price-error" className="error-text">{t('positive')}</p>}
 <div className="output" aria-live="polite"><span>{t('perUnit')}</span><output htmlFor="price">{result===null?'—':currencyFormat(locale,report.currency,result)}</output></div></div>
 <aside><p className="kicker">{t('observed')}</p><h3>{t('budget')}</h3><p>{budget?currencyFormat(locale,budget.currency,budget.amount):t('noBudget')}</p><p>{t('forecast')}</p>{handoff==='delivery'&&<p>{t('handoffNote')}</p>}</aside></div>;
}