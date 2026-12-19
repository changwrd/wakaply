import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {isUuid} from '@/phase2/rules';
import {loadPublishedDemand} from '@/evidence/discovery';
import {PublishedFindingReport} from '@/evidence/discovery-ui';
import {textFor} from '@/phase2/copy';
import {Note} from '@/phase2/ui';
import {FreshPublicView} from '@/evidence/fresh-public-view';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{locale:string;id:string}>}){
 const {locale,id}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 if(!isUuid(id))notFound();const data=await loadPublishedDemand();
 if(data.failed)return <section className="wrap page-section phase-page"><h1>{textFor(locale)('published')}</h1><Note locale={locale} state="unavailable"/></section>;
 const finding=data.findings.find(item=>item.id===id);if(!finding)notFound();
 return <FreshPublicView renderToken={crypto.randomUUID()}><PublishedFindingReport locale={locale} finding={finding}/></FreshPublicView>;
}
