import type {ReactNode} from 'react';
import {ArrowUpRight,Bookmark,ClipboardList} from 'lucide-react';
import {Link} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {countFormat,countryName,dateFormat} from '@/services/explore';
import {textFor} from './copy';
import {FormMeta,Button} from './ui';
import {canEditRequest,requestDisposition} from './workspace-model';
import {savedReportLink,type RequestRow,type SavedRow} from './workspace-data';

export function WorkspaceEmpty({kind,title,detail,children}:{kind:'saved'|'requests';title:string;detail:string;children?:ReactNode}){
 const Icon=kind==='saved'?Bookmark:ClipboardList;
 return <div className="workspace-empty"><Icon size={22} aria-hidden="true"/><h3>{title}</h3><p>{detail}</p>{children}</div>;
}
export function WorkspaceHeading({label,title,detail,children}:{label:string;title:string;detail?:string;children?:ReactNode}){
 return <div className="workspace-heading"><div><p className="kicker marker">{label}</p><h1>{title}</h1>{detail&&<p>{detail}</p>}</div>{children}</div>;
}
export function RequestCard({row,locale,manage=false}:{row:RequestRow;locale:Locale;manage?:boolean}){
 const t=textFor(locale),removed=row.status==='withdrawn',disposition=requestDisposition(row.status,row.visibility);
 const action=(status:'fulfilled'|'withdrawn',label:string)=><form action="/api/wakaply/signal-state" method="post"><FormMeta locale={locale} from="requests"/>
  <input type="hidden" name="id" value={row.id}/><button type="submit" className="text-link" name="status" value={status}>{label}</button></form>;
 return <article className="workspace-record"><div className="workspace-record-head"><h3 dir="auto">{removed?t('withdrawn'):row.description}</h3><span className="tag">{t(row.status)}</span></div>
  <p>{!removed&&<><bdi>{row.location}</bdi>, {countryName(locale,row.country)} · </>}{dateFormat(locale,String(row.created_at))} · {t(row.visibility)}</p>
  {row.code==='device_import'&&<small>{t('importLocal')}</small>}
  {manage&&disposition&&<div className="workspace-record-controls actions">
   {canEditRequest(row.status)&&<>{row.editable===true&&<Link className="text-link" href={`/workspace/requests/new?edit=${row.id}`}>{t('edit')}</Link>}{action('fulfilled',t('fulfill'))}</>}
   <details className="workspace-disposition"><summary>{t(disposition)}</summary><p>{t('dispositionNote')}</p>{action('withdrawn',t('confirm'))}</details>
  </div>}
 </article>;
}
export function SavedCard({row,locale,manage=false}:{row:SavedRow;locale:Locale;manage?:boolean}){
 const t=textFor(locale),record=savedReportLink(row,locale);
 return <article className="workspace-record"><div className="workspace-record-head"><h3 dir="auto">{record?.title??t('reportUnavailable')}</h3>
  {record?.demo&&<span className="tag">{t('demo')}</span>}</div><p>{dateFormat(locale,String(row.created_at))}</p>
  <div className="actions">{record&&<Link className="text-link" prefetch={false} href={record.href}>{t('report')} <ArrowUpRight size={16} aria-hidden="true"/></Link>}
  {manage&&<form action="/api/wakaply/save-report" method="post"><FormMeta locale={locale} from="saved"/><input type="hidden" name="report" value={row.report_key}/><Button>{t('removeSaved')}</Button></form>}</div>
 </article>;
}
export function WorkspacePaging({locale,path,page,more,params={}}:{locale:Locale;path:string;page:number;more:boolean;params?:Record<string,string>}){
 if(page===1&&!more)return null;
 const t=textFor(locale),href=(number:number)=>`${path}?${new URLSearchParams({...params,page:String(number)})}`;
 return <nav className="workspace-paging actions" aria-label={t('pageNumber')}>
  {page>1&&<Link className="button secondary" href={href(page-1)}>{t('back')}</Link>}
  <span>{t('pageNumber')} {countFormat(locale,page)}</span>
  {more&&<Link className="button secondary" href={href(page+1)}>{t('nextPage')}</Link>}
 </nav>;
}