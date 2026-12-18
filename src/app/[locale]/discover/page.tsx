import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {Discover} from '@/features/discover';
import {PublishedPreview} from '@/phase2/public-ui';
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);return <><PublishedPreview locale={locale}/><Discover reports={demoReports(locale)}/></>}