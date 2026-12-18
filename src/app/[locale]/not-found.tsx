import {useTranslations} from 'next-intl';
import {Link} from '@/i18n/routing';
export default function Missing(){const t=useTranslations();return <section className="wrap page-section"><p className="kicker marker">404</p><h1>{t('notFound')}</h1><Link className="button primary" href="/discover">{t('explore')}</Link></section>}