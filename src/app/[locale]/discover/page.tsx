import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {Discover} from '@/features/discover';
import {param,type Search} from '@/phase2/ui';
import {loadPublishedDemand,type PublishedFilters} from '@/evidence/discovery';
import {DiscoveryNav,PublishedDemandExplorer} from '@/evidence/discovery-ui';
import {countryName} from '@/services/explore';
import {geographyLabels} from '@/evidence/report-labels';
import {FreshPublicView} from '@/evidence/fresh-public-view';
import {messages} from '@/i18n/messages';
import {publicMetadata} from '@/i18n/site';
export const dynamic='force-dynamic';
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params,safe=isLocale(locale)?locale:'en',t=messages(safe);
 return publicMetadata({locale:safe,path:`/${safe}/discover`,title:`${t.discover} · Wakaply`,description:t.intro});
}
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const search=await searchParams,view=param(search,'view')==='published'?'published':'examples';
 if(view==='examples'){
  const reports=demoReports(locale),collator=new Intl.Collator(locale);
  // Resolve locale data on the server only; browser ICU rules can differ.
  const regions=[...new Set(reports.map(report=>report.country))].map(code=>({code,label:countryName(locale,code)}))
   .sort((a,b)=>collator.compare(a.label,b.label)||(a.code<b.code?-1:a.code>b.code?1:0));
  const code=param(search,'country').trim();
  return <><div className="wrap demand-switch-wrap"><DiscoveryNav locale={locale} view="examples"/></div><Discover key={`${locale}:${code}`} reports={reports} regions={regions}
   initialCountry={regions.some(region=>region.code===code)?code:''} geography={geographyLabels(locale,'examples')}/></>;
 }
 const rawSort=param(search,'sort'),sort=rawSort==='oldest'||rawSort==='coverage'?rawSort:'recent';
 const filters:PublishedFilters={q:param(search,'q').trim().slice(0,100),country:param(search,'country').trim().slice(0,2),
  category:param(search,'category').trim(),kind:param(search,'kind').trim(),period:param(search,'period').trim().slice(0,10),sort};
 const data=await loadPublishedDemand();
 const explorer=<PublishedDemandExplorer locale={locale} data={data} filters={filters}/>;
 return <><div className="wrap demand-switch-wrap"><DiscoveryNav locale={locale} view="published"/></div>
  {data.findings.length?<FreshPublicView renderToken={crypto.randomUUID()}>{explorer}</FreshPublicView>:explorer}</>;
}
