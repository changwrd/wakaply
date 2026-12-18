import {randomUUID} from 'node:crypto';
import type {Locale} from '@/i18n/locales';
import {textFor} from './copy';
import {categories,budgets,kinds,urgencies,visibilities} from './rules';
import {Field,FormMeta,Check,RegionOptions,CurrencyOptions,LocaleOptions,Button,plain,isOn} from './ui';
import {DraftForm} from './draft-form';
type Existing=Record<string,unknown>;
export function Editor({locale,organization='',row,organizations=[],completed='',viewer,backToInsights=false}:{locale:Locale;organization?:string;row?:Existing;organizations?:{id:string;name:string}[];completed?:string;viewer:string;backToInsights?:boolean}){
 const t=textFor(locale),business=Boolean(organization),id=plain(row?.id),scope=plain(row?.visibility)||'private';
 const query=new URLSearchParams(business?{org:organization}:{});if(id)query.set('edit',id);if(backToInsights)query.set('back','insights');
 const resume=`/${locale}/workspace/${business?'business/missed-sales/new':'requests/new'}${query.size?'?'+query:''}`;
 const options=(values:readonly (typeof categories[number]|typeof budgets[number]|typeof kinds[number]|typeof urgencies[number]|typeof visibilities[number])[])=>values.map(v=><option key={v} value={v}>{t(v)}</option>);
 return <DraftForm action={`/api/wakaply/${business?'sale-save':'signal-save'}`} draft={`wakaply.phase2.${viewer}.${organization||'personal'}.${id||'new'}`} completed={completed} initialKey={randomUUID()}>
  <FormMeta locale={locale} from={business?'business':'request-editor'}/><input type="hidden" name="id" value={id}/>{business&&<input type="hidden" name="organization" value={organization}/>}
  <input type="hidden" name="returnTo" value={resume}/>
  {business&&id&&backToInsights&&<input type="hidden" name="back" value="insights"/>}
  <h2>{t('details')}</h2>
  <Field name="description" label={t(business?'requested':'description')} value={plain(row?.description)} area minLength={business?1:10}/>
  {business&&<><p className="phase-hint">{t('noContact')}</p><Field name="reason" label={t('reason')} value={plain(row?.reason)} area max={300}/></>}
  <div className="form-grid">
   <Field name="kind" label={t('type')} value={plain(row?.kind)||'product'}>{options(business?['product','service']:kinds)}</Field>
   <Field name="category" label={t('category')} value={plain(row?.category)||'other'}>{options(categories)}</Field>
   <Field name="country" label={t('country')} value={plain(row?.country)}><RegionOptions locale={locale}/></Field>
   <Field name="location" label={t('city')} value={plain(row?.location)} max={120}/>
   <Field name="quantity" label={`${t('quantity')} · ${t('optional')}`} value={plain(row?.quantity)} optional max={20}/>
   <Field name="budget" label={`${t('budget')} · ${t('optional')}`} value={plain(row?.budget)} optional max={20}/>
   <Field name="currency" label={t('currency')} value={plain(row?.currency)||'USD'}><CurrencyOptions locale={locale}/></Field>
   <Field name="budgetUnit" label={t('budgetUnit')} value={plain(row?.budget_unit)||'total'}>{options(budgets)}</Field>
   <Field name="urgency" label={t('urgency')} value={plain(row?.urgency)||'flexible'}>{options(urgencies)}</Field>
   <Field name="language" label={t('languageOriginal')} value={plain(row?.original_language)||locale}><LocaleOptions/></Field>
   {business&&<Field name="date" label={t('recordDate')} value={plain(row?.sale_date)||new Date().toISOString().slice(0,10)} type="date"/>}
   {!business&&<>
    <Field name="visibility" label={t('visibility')} value={scope}>{options(visibilities)}</Field>
    <Field name="organization" label={t('organization')} value={plain(row?.organization_id)} optional><option value="">—</option>{organizations.map(org=><option value={org.id} key={org.id}>{org.name}</option>)}</Field>
   </>}
  </div>
  {business?<Check name="anonymized" label={t('anonymized')} initial={isOn(row?.anonymized_analysis)}/>:<>
   <p className="phase-hint">{t('noContact')}</p>
   <Check name="processing" label={t('processing')} initial={isOn(row?.processing_consent)}/>
   <Check name="sharing" label={t('sharingConsent')} initial={isOn(row?.sharing_consent)}/>
  </>}
  <Button primary>{t(business&&!id?'recordSale':'saveChanges')}</Button>
 </DraftForm>;
}
