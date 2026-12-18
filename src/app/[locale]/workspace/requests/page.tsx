import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {Link} from '@/i18n/routing';
import {DeviceImport} from '@/phase2/device-import';
import {DraftCompletion} from '@/phase2/draft-completion';
import {textFor} from '@/phase2/copy';
import {Button,Field,Note,ModeNote,param,type Search} from '@/phase2/ui';
import {listWorkspaceRequests,requestPageSize,workspaceIdentity} from '@/phase2/workspace-data';
import {pageIndex,requestFilter,requestStatuses} from '@/phase2/workspace-model';
import {RequestCard,WorkspaceEmpty,WorkspaceHeading,WorkspacePaging} from '@/phase2/workspace-ui';

export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 const term=param(search,'q').trim().slice(0,100),status=requestFilter(param(search,'status')),page=pageIndex(param(search,'page'));
 const data=user?await listWorkspaceRequests(user,term,status,page).catch(()=>null):null;
 return <section className="wrap page-section phase-page workspace-page">
  <WorkspaceHeading label={t('personal')} title={t('myRequests')} detail={t('withdrawnNote')}>{user&&<Link className="button primary" href="/workspace/requests/new">{t('express')}</Link>}</WorkspaceHeading>
  {!user?<ModeNote locale={locale}/>:!data?<Note locale={locale} state="unavailable"/>:<>
   <DraftCompletion viewer={user.id} completed={param(search,'completed').trim()}/>
   <Note locale={locale} state={param(search,'state')}/>
   <form className="workspace-filters phase-filters" method="get">
    <Field name="q" type="search" value={term} label={t('searchRequests')} max={100} optional/>
    <Field name="status" label={t('requestStatus')} value={status} optional><option value="">{t('all')}</option>{requestStatuses.map(v=><option key={v} value={v}>{t(v)}</option>)}</Field>
    <Button>{t('search')}</Button><Link className="text-link" href="/workspace/requests">{t('clear')}</Link>
   </form>
   <div className="workspace-panel workspace-list">{data.rows.length?data.rows.slice(0,requestPageSize).map(row=><RequestCard key={row.id} row={row} locale={locale} manage/>):
    <WorkspaceEmpty kind="requests" title={term||status||page>1?t('empty'):t('emptyRequestsTitle')} detail={term||status||page>1?t('emptyDesc'):t('emptyRequestsNote')}>
     <Link className="text-link" href={term||status||page>1?'/workspace/requests':'/workspace/requests/new'}>{t(term||status||page>1?'clear':'express')}</Link>
    </WorkspaceEmpty>}
   </div>
   <WorkspacePaging locale={locale} path="/workspace/requests" page={page} more={data.rows.length>requestPageSize} params={{q:term,status}}/>
   <DeviceImport locale={locale} existing={data.imports}/>
  </>}
 </section>;
}