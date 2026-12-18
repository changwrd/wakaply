'use client';
import {Bookmark, Building2, ClipboardList, Compass, LogOut, ShieldCheck, UserRound} from 'lucide-react';
import {Link,usePathname} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {textFor} from './copy';
import {workspaceActive} from './workspace-model';
const routes=[['overview','/workspace',Compass],['myRequests','/workspace/requests',ClipboardList],['savedReports','/workspace/saved',Bookmark],['profile','/workspace/profile',UserRound],['team','/workspace/business',Building2],['admin','/workspace/admin',ShieldCheck]] as const;
export function WorkspaceNav({locale,admin}:{locale:Locale;admin:boolean}){
 const t=textFor(locale),path=usePathname();
 return <aside className="workspace-rail"><p className="kicker marker">{t('account')}</p>
  <nav aria-label={t('workspaceNav')}><ul>{routes.filter(([label])=>label!=='admin'||admin).map(([label,href,Icon])=>
   <li key={href}><Link href={href} prefetch={false} aria-current={workspaceActive(path,href)?'page':undefined}><Icon size={17} aria-hidden="true"/>{t(label)}</Link></li>)}</ul></nav>
  <form action="/api/wakaply/signout" method="post"><input type="hidden" name="locale" value={locale}/><input type="hidden" name="from" value="signin"/>
   <button className="workspace-signout" type="submit"><LogOut size={17} aria-hidden="true"/>{t('signout')}</button>
  </form>
 </aside>;
}
