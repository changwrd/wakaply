import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {businessSection} from '@/phase2/business-model';
import {BusinessPage} from '@/phase2/business-pages';
import type {Search} from '@/phase2/ui';
export const metadata={robots:{index:false,follow:false},referrer:'strict-origin'};
export default async function Page({params,searchParams}:{params:Promise<{locale:string;section:string[]}>;searchParams:Promise<Search>}){
 const {locale,section}=await params;const view=businessSection(section.join('/'));
 if(!isLocale(locale)||!view||view==='overview')notFound();setRequestLocale(locale);
 return <BusinessPage locale={locale} section={view} search={await searchParams}/>;
}