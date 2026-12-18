'use client';
import {useLocale,useTranslations} from 'next-intl';
import {useTransition} from 'react';
import {Globe2, ChevronDown, Menu} from 'lucide-react';
import {Link,usePathname,useRouter} from '@/i18n/routing';
import {locales,languages,isLocale} from '@/i18n/locales';
import {Brand} from './icons';
const nav=[['discover','/discover'],['how','/how-it-works'],['business','/for-businesses'],['account','/workspace']] as const;
export function Header(){
 const t=useTranslations(),locale=useLocale(),path=usePathname(),router=useRouter();
 const [pending,start]=useTransition();
 const links=nav.map(([label,href])=><Link key={label} href={href} aria-current={path.startsWith(href)?'page':undefined}>{t(label)}</Link>);
 return <><a href="#content" className="skip">{t('skip')}</a><header className="header"><div className="wrap header-inner">
  <Link href="/" aria-label="Wakaply"><Brand/></Link><nav className="desktop-nav" aria-label={t('menu')}>{links}</nav><div className="header-actions">
   <label className="language"><Globe2 size={17} aria-hidden="true"/><select aria-label={t('language')} value={locale} disabled={pending} onChange={e=>{const target=e.target.value;if(!isLocale(target))return;const {search,hash}=window.location;start(()=>router.replace(`${path}${search}${hash}`,{locale:target,scroll:false}));}}>{locales.map((l,i)=><option key={l} value={l} lang={l}>{languages[i]}</option>)}</select><ChevronDown size={13} aria-hidden="true"/></label>
   <Link className="button small primary header-cta" href="/express-a-need">{t('express')}</Link>
   <details className="mobile-nav"><summary aria-label={t('menu')}><Menu size={22}/></summary><nav aria-label={t('menu')} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open')}}>{links}<Link href="/express-a-need">{t('express')}</Link></nav></details>
  </div></div></header></>;
}