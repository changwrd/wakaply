import {useTranslations} from 'next-intl';
import {Link} from '@/i18n/routing';
import {Brand} from './icons';
export function Footer(){const t=useTranslations();return <footer className="footer"><div className="wrap footer-inner"><div><Link href="/" aria-label="Wakaply"><Brand/></Link><p>{t('transparent')}</p></div><nav aria-label={t('menu')}><Link href="/discover">{t('discover')}</Link><Link href="/how-it-works">{t('how')}</Link><Link href="/for-businesses">{t('business')}</Link><Link href="/express-a-need">{t('express')}</Link></nav><small>© Wakaply</small></div></footer>}