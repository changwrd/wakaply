import {PersistentEntryLink} from '@/phase2/public-ui';
import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {localizedFieldOptions} from '@/services/form-options';
import {Express} from '@/features/express';
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);return <><PersistentEntryLink locale={locale}/><Express options={localizedFieldOptions(locale)}/></>}