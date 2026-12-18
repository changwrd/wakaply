import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {Link} from '@/i18n/routing';
import {Editor} from '@/phase2/editor';
import {textFor} from '@/phase2/copy';
import {ModeNote,Note,param,type Search} from '@/phase2/ui';
import {isUuid} from '@/phase2/rules';
import {loadRequestEditor,workspaceIdentity} from '@/phase2/workspace-data';
import {canEditRequest} from '@/phase2/workspace-model';
import {WorkspaceHeading} from '@/phase2/workspace-ui';
import {ContributionPanel} from '@/evidence/panels';

export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<Search>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);const t=textFor(locale),search=await searchParams,user=await workspaceIdentity(locale);
 const edit=param(search,'edit').trim();if(edit&&!isUuid(edit))notFound();
 const data=user?await loadRequestEditor(user,edit).catch(()=>null):null;
 if(edit&&data&&(!data.row||data.row.editable!==true||!canEditRequest(data.row.status)))notFound();
 return <section className="wrap page-section phase-page workspace-page">
  <WorkspaceHeading label={t('myRequests')} title={t(edit?'editRequest':'express')} detail={t('editorNote')}><Link className="text-link" href="/workspace/requests">{t('viewRequests')}</Link></WorkspaceHeading>
  <Note locale={locale} state={param(search,'state')}/>
  {!user?<ModeNote locale={locale}/>:!data?<Note locale={locale} state="unavailable"/>:<div className="workspace-editor">
   <Editor key={edit||'new'} locale={locale} viewer={user.id} row={data.row} organizations={data.organizations}/>
   {edit&&<ContributionPanel locale={locale} user={user} id={edit} problem={['invalid','forbidden'].includes(param(search,'state'))}/>}
  </div>}
 </section>;
}
