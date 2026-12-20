import {getTranslations,setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {MessagesSquare, Database, ClipboardList, Sparkles, GitMerge, SearchCheck, UserRoundCheck} from 'lucide-react';
import {Link} from '@/i18n/routing';
import {isLocale} from '@/i18n/locales';
import {OutArrow} from '@/components/icons';
import {messages} from '@/i18n/messages';
import {publicMetadata} from '@/i18n/site';
const stages=[[MessagesSquare,'requests','local',true],[Database,'external','externalDesc',false],[ClipboardList,'missed','merchantDesc',true],[Sparkles,'ai','aiDesc',false],[GitMerge,'matching','matchingDesc',true],[SearchCheck,'assess','unknownSupply',false],[UserRoundCheck,'validate','validateDesc',false]] as const;
export async function generateMetadata({params}:{params:Promise<{locale:string}>}){
 const {locale}=await params,safe=isLocale(locale)?locale:'en',t=messages(safe);
 return publicMetadata({locale:safe,path:`/${safe}/how-it-works`,title:`${t.how} · Wakaply`,description:t.process});
}
export default async function Page({params}:{params:Promise<{locale:string}>}){const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=await getTranslations({locale});const number=new Intl.NumberFormat(locale,{minimumIntegerDigits:2});return <section className="wrap page-section workflow"><p className="kicker marker">{t('eyebrow')}</p><h1>{t('how')}</h1><p className="lede">{t('process')}</p><ol className="timeline">{stages.map(([Icon,title,desc,built],i)=><li key={title}><span className="timeline-number">{number.format(i+1)}</span><div><span className={`tag ${built?'built':''}`}><i/>{t(built?'built':'planned')}</span><h2><Icon size={25} aria-hidden="true"/>{t(title)}</h2><p>{t(desc)}</p></div></li>)}</ol><Link className="button primary" href="/discover">{t('explore')}<OutArrow/></Link></section>}
