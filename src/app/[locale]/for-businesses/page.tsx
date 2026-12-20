import {PersistentEntryLink} from '@/phase2/public-ui';
import {getTranslations,setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {localizedFieldOptions} from '@/services/form-options';
import {MissedSales} from '@/features/missed-sales';
import {messages} from '@/i18n/messages';
import {publicMetadata} from '@/i18n/site';
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params,safe=isLocale(locale)?locale:'en',t=messages(safe);
 return publicMetadata({locale:safe,path:`/${safe}/for-businesses`,title:`${t.business} · Wakaply`,description:t.merchantDesc});
}
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=await getTranslations({locale});return <><PersistentEntryLink locale={locale} business/><section className="wrap page-section"><p className="kicker marker">{t('business')}</p><h1>{t('merchantTitle')}</h1><p className="lede">{t('merchantDesc')}</p><MissedSales options={localizedFieldOptions(locale)}/></section></>}
