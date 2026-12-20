import type {Metadata} from 'next';
import type {Locale} from './locales.ts';

export const SITE_URL='https://wakaply.vercel.app';
export const siteUrl=(path='')=>`${SITE_URL}${path.startsWith('/')?path:`/${path}`}`;
export const ogLocales:Record<Locale,string>={
 en:'en_US',zh:'zh_CN',es:'es_ES',fr:'fr_FR',ar:'ar_SA',he:'he_IL',de:'de_DE',ko:'ko_KR',ja:'ja_JP'
};
export const socialImage={
 url:siteUrl('/og-image.png'),width:1200,height:630,
 alt:'Wakaply — Discover demand before investing in supply.'
};
export function publicMetadata({locale,path,title,description}:{locale:Locale;path:string;title:string;description:string}):Metadata{
 const url=siteUrl(path);
 return {metadataBase:new URL(SITE_URL),title,description,alternates:{canonical:url},
  openGraph:{title,description,url,siteName:'Wakaply',locale:ogLocales[locale],type:'website',images:[socialImage]},
  twitter:{card:'summary_large_image',title,description,images:[socialImage.url]}};
}
