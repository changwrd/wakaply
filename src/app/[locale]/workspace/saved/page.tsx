import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {Link} from '@/i18n/routing';
import {textFor} from '@/phase2/copy';
import {Note,ModeNote,param,type Search} from '@/phase2/ui';
import {workspaceIdentity,listWorkspaceSaved,savedPageSize} from '@/phase2/workspace-data';
import {pageIndex} from '@/phase2/workspace-model';
import {SavedCard,WorkspaceEmpty,WorkspaceHeading,WorkspacePaging} from '@/phase2/workspace-ui';

export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 const page=pageIndex(param(search,'page')),rows=user?await listWorkspaceSaved(user,page).catch(()=>null):null;
 return <section className="wrap page-section phase-page workspace-page">
  <WorkspaceHeading label={t('personal')} title={t('savedReports')} detail={t('savedNote')}><Link className="button secondary" href="/discover">{t('explore')}</Link></WorkspaceHeading>
  <Note locale={locale} state={param(search,'state')}/>
  {!user?<ModeNote locale={locale}/>:!rows?<Note locale={locale} state="unavailable"/>:<>
   <div className="workspace-panel workspace-list">{rows.length?rows.slice(0,savedPageSize).map(row=><SavedCard key={row.report_key} locale={locale} row={row} manage/>):
    <WorkspaceEmpty kind="saved" title={t('emptySavedTitle')} detail={t('emptySavedNote')}><Link className="text-link" href="/discover">{t('explore')}</Link></WorkspaceEmpty>}
   </div>
   <WorkspacePaging locale={locale} path="/workspace/saved" page={page} more={rows.length>savedPageSize}/>
  </>}
 </section>;
}