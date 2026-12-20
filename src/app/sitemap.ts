import type {MetadataRoute} from 'next';
import {demoReports} from '@/demo/fixtures';
import {locales} from '@/i18n/locales';
import {siteUrl} from '@/i18n/site';

export default function sitemap():MetadataRoute.Sitemap{
 const paths=['','/discover','/how-it-works','/for-businesses','/express-a-need',
  ...demoReports('en').map(report=>`/discover/${report.id}`)];
 return paths.flatMap(path=>{
  const languages=Object.fromEntries(locales.map(locale=>[locale,siteUrl(`/${locale}${path}`)]));
  return locales.map(locale=>({url:languages[locale],alternates:{languages}}));
 });
}
