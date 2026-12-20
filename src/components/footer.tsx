'use client';

import {useLocale,useTranslations} from 'next-intl';
import {Link} from '@/i18n/routing';
import {homeText} from '@/home/copy';
import {isLocale} from '@/i18n/locales';
import {Brand} from './icons';

export function Footer(){
 const t=useTranslations(),activeLocale=useLocale(),locale=isLocale(activeLocale)?activeLocale:'en';
 return <footer className="footer"><div className="wrap">
  <div className="footer-inner">
   <div className="footer-brand"><Link href="/" aria-label="Wakaply"><Brand/></Link><p>{homeText(locale,'footerDesc')}</p></div>
   <nav className="footer-nav" aria-label={t('menu')}>
    <div><h2>{homeText(locale,'footerProduct')}</h2>
     <Link href="/discover">{t('discover')}</Link><Link href="/how-it-works">{t('how')}</Link>
     <Link href="/for-businesses">{t('business')}</Link><Link href="/express-a-need">{t('express')}</Link></div>
    <div><h2>{t('account')}</h2><Link href="/workspace">{t('account')}</Link>
     <a href="https://github.com/changwrd/wakaply" target="_blank" rel="noreferrer">{homeText(locale,'footerGithub')}</a></div>
   </nav>
  </div>
  <div className="footer-bottom"><small>© 2026 Wakaply</small><span>{t('transparent')}</span></div>
 </div></footer>;
}
