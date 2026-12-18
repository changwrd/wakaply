import type {ReactNode} from 'react';
import {Link} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {countFormat,countryName,dateFormat} from '@/services/explore';
import {textFor} from './copy';
import {businessHref,businessPath,managesSale,type BusinessSection,type BusinessRole} from './business-model';
import type {DemandGroup,Organization,Sale} from './business-data';
import {Button,FormMeta,Note} from './ui';
import {insightText,presentationText} from '@/insights/copy';
import {formatDecimal} from '@/insights/summary';
const tabs=[['overview','overview'],['missed-sales','missed'],['requests','customerRequests'],['recurring','repeat'],['insights','insights'],['members','members'],['settings','businessSettings']] as const;
export function BusinessFrame({locale,section,org,organizations,children,view}:{locale:Locale;section:BusinessSection;org?:Organization;organizations:Organization[];children:ReactNode;view?:string}){
 const t=textFor(locale);
 return <section className="wrap page-section phase-page business-space">
  <div className="business-masthead"><div><p className="kicker marker">{t('team')}</p>
   <div className="business-title"><h1>{org?<bdi>{org.name}</bdi>:t('team')}</h1>{org&&<span className="tag">{t(org.role)}</span>}</div></div>
   {organizations.length>0&&<form method="get" action={`/${locale}${businessPath(section)}`} className="business-switcher">
    {section==='insights'&&view&&['overview','suggested','confirmed','dismissed','consent','history'].includes(view)&&<input type="hidden" name="view" value={view}/>}
    <label className="phase-field">{t('organization')}<select key={org?.id??'none'} name="org" defaultValue={org?.id??''} required>
     {!org&&<option value="">{t('choose')}</option>}{organizations.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label><Button>{t('switchOrganization')}</Button>
   </form>}
  </div>
  <nav className="business-nav" aria-label={t('businessNav')}><ul>{tabs.map(([path,label])=><li key={path}>
   <Link aria-current={(section==='missed-sales/new'?'missed-sales':section)===path?'page':undefined} prefetch={false} href={businessHref(path,org?.id)}>{label==='insights'?insightText(locale,'title'):t(label)}</Link>
  </li>)}</ul></nav>
  {children}
 </section>;
}
export function BusinessHeading({title,detail,children}:{title:string;detail?:string;children?:ReactNode}){
 return <div className="business-heading"><div><h2>{title}</h2>{detail&&<p>{detail}</p>}</div>{children}</div>;
}
export function BusinessEmpty({title,detail,children}:{title:string;detail:string;children?:ReactNode}){
 return <div className="business-empty"><h3>{title}</h3><p>{detail}</p>{children}</div>;
}
export function BusinessMeta({locale,org}:{locale:Locale;org?:string}){
 return <><FormMeta locale={locale} from="business"/>{org&&<input type="hidden" name="organization" value={org}/>}</>;
}
export function BusinessPageLinks({locale,section,org,params,page,more}:{locale:Locale;section:BusinessSection;org:string;params?:Record<string,string>;page:number;more:boolean}){
 if(page===1&&!more)return null;const t=textFor(locale),link=(n:number)=>businessHref(section,org,{...params,page:String(n)});
 return <nav className="workspace-paging actions" aria-label={t('pageNumber')}>
  {page>1&&<Link className="button secondary" href={link(page-1)}>{t('back')}</Link>}
  <span>{t('pageNumber')} {countFormat(locale,page)}</span>{more&&<Link className="button secondary" href={link(page+1)}>{t('nextPage')}</Link>}
 </nav>;
}
export function SaleRows({items,locale,org,user,role,compact=false}:{items:Sale[];locale:Locale;org:string;user:string;role:BusinessRole;compact?:boolean}){
 const t=textFor(locale);
 return <div className="business-ledger">{items.map(sale=><article key={sale.id} className="workspace-record">
  <div className="workspace-record-head"><h3 dir="auto">{sale.description}</h3><span className="tag">{t(sale.urgency)}</span></div>
  <p><bdi>{sale.location}</bdi>, {countryName(locale,sale.country)} · {dateFormat(locale,sale.sale_date)} · {t(sale.category)}</p>
  {!compact&&<><p dir="auto">{sale.reason}</p><div className="business-values">
   {sale.quantity!==null&&<span>{t('quantity')}: <bdi>{formatDecimal(locale,sale.quantity)}</bdi> ({presentationText(locale,'unitUnknown')})</span>}
   {sale.budget!==null&&<span>{t('budget')}: <bdi>{formatDecimal(locale,sale.budget,sale.currency)}</bdi> · {t(sale.budget_unit)}</span>}
   <span>{t('anonymized')} · {t(sale.anonymized_analysis?'permissionGranted':'permissionNotGranted')}</span>
  </div>
  {managesSale(role,user,sale.contributor_id)&&<div className="actions workspace-record-controls">
   <Link className="text-link" href={businessHref('missed-sales/new',org,{edit:sale.id})}>{t('edit')}</Link>
   <Link className="text-link" href={businessHref('insights',org,{view:'consent',sale:sale.id})}>{insightText(locale,'consent')}</Link>
   <details className="workspace-disposition"><summary>{t('del')}</summary><p>{t('dispositionNote')}</p>
    <form action="/api/wakaply/sale-delete" method="post"><BusinessMeta locale={locale} org={org}/><input name="id" type="hidden" value={sale.id}/><button className="text-link">{t('confirm')}</button></form>
   </details>
  </div>}</>}
 </article>)}</div>;
}
export function DemandRows({rows,locale,org,compact=false}:{rows:DemandGroup[];locale:Locale;org:string;compact?:boolean}){
 const t=textFor(locale);
 return <div className="business-ledger">{rows.map(item=><article className="workspace-record" key={item.representative}>
  <div className="workspace-record-head"><h3 dir="auto">{item.title}</h3><span className="tag">{countFormat(locale,Number(item.n))} · {t('matchingRecords')}</span></div>
  {!compact&&<dl className="business-demand-facts"><div><dt>{t('knownQuantity')}</dt><dd>{item.quantity===null?t('noQuantity'):<><bdi>{formatDecimal(locale,item.quantity)}</bdi> ({presentationText(locale,'unitUnknown')}) · {countFormat(locale,Number(item.known))} {t('reportingQuantity')}</>}</dd></div>
   <div><dt>{t('budgetRanges')}</dt><dd>{item.ranges.length?<ul>{item.ranges.map(range=><li key={`${range.currency}:${range.unit}`}>
    <bdi>{formatDecimal(locale,range.low,range.currency)}</bdi>{range.low!==range.high&&<> – <bdi>{formatDecimal(locale,range.high,range.currency)}</bdi></>} · {t(range.unit)}
   </li>)}</ul>:t('noBudgetRange')}</dd></div></dl>}
  <Link className="text-link" href={businessHref('missed-sales',org,{match:item.representative})}>{t('supportingSales')}</Link>
 </article>)}</div>;
}
export function BusinessUnavailable({locale}:{locale:Locale}){return <Note locale={locale} state="unavailable"/>;}
