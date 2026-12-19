import {useLocale,useTranslations} from 'next-intl';
import type {FictionalReport} from '@/domain/demand';
import {countFormat,countryName,dateFormat} from '@/services/explore';
import {Link} from '@/i18n/routing';
import {OutArrow,categoryIcons} from './icons';
export function ReportCard({report:r,countryLabel}:{report:FictionalReport;countryLabel?:string}){
 const t=useTranslations(),locale=useLocale(),Icon=categoryIcons[r.category];
 return <article className="report-card"><div className="card-top"><span className="category-icon"><Icon size={21} aria-hidden="true"/></span><span className="kicker">{t(r.category)} · {t(r.type)}</span></div><p className="place">{r.city}, {countryLabel??countryName(locale,r.country)}</p><h3>{r.title}</h3><p className="card-quote">“{r.evidence[0].text}”</p><div className="card-meta"><span>{countFormat(locale,r.evidence.length)} · {t('requestCount')}</span><time dateTime={r.date}>{dateFormat(locale,r.date)}</time></div><Link href={`/discover/${r.id}`} className="text-link" aria-label={`${t('report')}: ${r.title}`}>{t('report')} <OutArrow/></Link></article>;
}
