import type {Locale} from '@/i18n/locales';
import {messages} from '@/i18n/messages';
import {textFor} from '@/phase2/copy';
import {countFormat,currencyFormat} from '@/services/explore';
import {formatDecimal} from '@/insights/summary';
import {exampleBudgetSeries} from '@/domain/report-intelligence';
import type {FictionalReport} from '@/domain/demand';
import type {PublicFinding} from './model';
import {reportText} from './report-copy';
import {discoveryText} from './discovery-copy';

export function PublishedBudget({locale,budget}:{locale:Locale;budget:PublicFinding['budget']}){
 const t=textFor(locale),d=(key:Parameters<typeof reportText>[1])=>reportText(locale,key);
 return <section id="report-budget" className="report-section"><h2>{d('budget')}</h2>
  {budget?<figure className="budget-band">
   <figcaption>{discoveryText(locale,'budgetBand')} · {t(budget.basis)}</figcaption>
   <div className="budget-rule" aria-hidden="true"/>
   <div className="budget-endpoints"><bdi>{formatDecimal(locale,String(budget.bandLow),budget.currency)}</bdi><bdi>{formatDecimal(locale,String(budget.bandHigh),budget.currency)}</bdi></div>
   <p className="phase-hint">{d('bandNote')}</p>
  </figure>:<p>{d('unavailable')}</p>}
 </section>;
}
export function ExampleBudget({locale,report}:{locale:Locale;report:FictionalReport}){
 const m=messages(locale),d=(key:Parameters<typeof reportText>[1])=>reportText(locale,key);
 const {series,missing}=exampleBudgetSeries(report.evidence);
 return <section id="report-budget" className="report-section"><h2>{d('budget')}</h2>
  <p className="phase-hint">{d('exampleUnits')}</p>
  {series.length===0?<p>{m.noBudget}</p>:series.map(({currency,amounts})=><figure className="budget-series" key={currency}>
   <figcaption><bdi>{currency}</bdi> · {m.observed}</figcaption>
   <ul>{amounts.map((amount,index)=><li key={index}><bdi>{currencyFormat(locale,currency,amount)}</bdi>
    <meter aria-hidden="true" min={0} max={Math.max(1,amounts[amounts.length-1])} value={amount}/></li>)}</ul>
  </figure>)}
  <p>{d('missing')}: {countFormat(locale,missing)}</p>
 </section>;
}
export function Interpretation({locale,fictional}:{locale:Locale;fictional:boolean}){
 const m=messages(locale),d=(key:Parameters<typeof reportText>[1])=>reportText(locale,key);
 return <section id="report-interpretation" className="report-section report-interpretation"><h2>{d('interpretation')}</h2>
  <dl>
   <div><dt>{d('supports')}</dt><dd>{fictional?m.demoDesc:d('publishedSupports')}</dd></div>
   <div><dt>{d('unknown')}</dt><dd>{fictional?m.limitationsDesc:d('publishedUnknown')}</dd></div>
   <div><dt>{d('validateNext')}</dt><dd>{d('next')}</dd></div>
  </dl>
 </section>;
}
