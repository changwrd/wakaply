import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {BusinessPage} from '@/phase2/business-pages';
import type {Search} from '@/phase2/ui';
export const metadata={robots:{index:false,follow:false},referrer:'strict-origin'};
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 return <BusinessPage locale={locale} section="overview" search={await searchParams}/>;
}