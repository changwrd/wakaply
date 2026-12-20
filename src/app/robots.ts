import type {MetadataRoute} from 'next';
import {siteUrl} from '@/i18n/site';

export default function robots():MetadataRoute.Robots{
 return {
  rules:{userAgent:'*',allow:'/',disallow:['/api/','/*/workspace','/*/account','/auth/']},
  sitemap:siteUrl('/sitemap.xml')
 };
}
