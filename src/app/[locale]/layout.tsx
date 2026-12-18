import type {ReactNode} from 'react';
import {NextIntlClientProvider} from 'next-intl';
import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {direction,isLocale,locales} from '@/i18n/locales';
import {messages} from '@/i18n/messages';
import {Header} from '@/components/header';
import {Footer} from '@/components/footer';
import '../style.css';
export const generateStaticParams=()=>locales.map(locale=>({locale}));
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){const {locale}=await params;const t=messages(isLocale(locale)?locale:'en');return {title:'Wakaply · '+t.eyebrow,description:t.intro,icons:{icon:'/wakaply.svg'}}}
export default async function Layout({children,params}:{children:ReactNode;params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 return <html lang={locale} dir={direction(locale)}><body><NextIntlClientProvider locale={locale} messages={messages(locale)}><Header/><main id="content" tabIndex={-1}>{children}</main><Footer/></NextIntlClientProvider></body></html>;
}