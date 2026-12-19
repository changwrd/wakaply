import {cache} from 'react';
import {protectedIdentity} from './data';
import {scoped,type Query,type Row,type Identity} from './db';
import type {Locale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {isUuid} from './rules';
import {openRequestStatuses,type RequestStatus} from './workspace-model';

// Apply explicit ownership in addition to RLS, including for platform administrators.
const owner=`d.contributor_id=wakaply.actor() and not exists(select 1 from wakaply.missed_sales m where m.signal_id=d.id)`;
const editable='(d.organization_id is null or wakaply.can_write(d.organization_id)) as editable';
const savedScope='r.user_id=wakaply.actor()';
export type RequestRow=Row&{id:string;status:RequestStatus;visibility:'private'|'organization'|'public';description:string;country:string;location:string;created_at:Date;code:string;editable:boolean};
type Profile={display_name:string;locale:string};
export type SavedRow={report_key:string;created_at:Date;description:string|null};
const demoPattern=/^demo:([a-z0-9-]+)$/;
export const workspaceIdentity=cache((locale:Locale)=>protectedIdentity(locale));
export const workspaceIsAdmin=cache(async (user:Identity)=>user.aal==='aal2'&&await scoped(user,q=>q<{ok:boolean}>('select wakaply.admin() as ok')).then(rows=>rows[0]?.ok===true).catch(()=>false));
export const hasAssignedAdminRole=cache(async (user:Identity)=>scoped(user,q=>q<{platform_admin:boolean}>(
 "select platform_admin from wakaply.profiles where id=wakaply.actor()")).then(rows=>rows[0]?.platform_admin===true).catch(()=>false));
const profileQuery=(q:Query)=>q<Profile>('select display_name,locale from wakaply.profiles where id=wakaply.actor()').then(rows=>rows[0]);
export const workspaceProfile=(user:Identity)=>scoped(user,profileQuery);
function requestsQuery(q:Query,term:string,status:RequestStatus|'',limit:number,offset=0){
 return q<RequestRow>(`select d.*,s.code,${editable} from wakaply.demand_signals d join wakaply.data_sources s on s.id=d.source_id
  where ${owner} and ($1='' or strpos(lower(d.description||' '||d.location),lower($1))>0)
   and ($2='' or d.status::text=$2) order by d.created_at desc,d.id desc limit $3::int offset $4::int`,term,status,limit,offset);
}
function savedQuery(q:Query,limit:number,offset=0){
 return q<SavedRow>(`select r.report_key,r.created_at,p.description from wakaply.saved_reports r
  left join lateral wakaply.public_signals(case when r.report_key ~ '^public:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   then substring(r.report_key from 8)::uuid else '00000000-0000-0000-0000-000000000000'::uuid end) p on r.report_key='public:'||p.id::text
  where ${savedScope} order by r.created_at desc,r.report_key limit $1::int offset $2::int`,limit,offset);
}
export function savedReportLink(row:SavedRow,locale:Locale){
 const demo=demoPattern.exec(row.report_key),id=demo?.[1];
 if(id){const report=demoReports(locale).find(r=>r.id===id);if(report)return {title:report.title,href:`/discover/${id}`,demo:true};}
 const key=row.report_key.slice(7);
 return row.report_key.startsWith('public:')&&isUuid(key)&&row.description?{title:row.description,href:`/discover/public/${key}`,demo:false}:null;
}
export const requestPageSize=20,savedPageSize=20;
export const listWorkspaceSaved=(user:Identity,page:number)=>scoped(user,q=>savedQuery(q,savedPageSize+1,(page-1)*savedPageSize));
export const listWorkspaceRequests=(user:Identity,term:string,status:RequestStatus|'',page:number)=>scoped(user,async q=>{
 const rows=await requestsQuery(q,term,status,requestPageSize+1,(page-1)*requestPageSize);
 const imports=await q<{client_key:string}>(`select d.client_key from wakaply.demand_signals d join wakaply.data_sources s on d.source_id=s.id where ${owner} and s.code='device_import' and d.organization_id is null`);
 return {rows,imports:imports.map(row=>row.client_key)};
});
export const loadRequestEditor=(user:Identity,id:string)=>scoped(user,async q=>{
 const organizations=await q<{id:string;name:string}>('select id,name from wakaply.organizations where wakaply.can_write(id) order by name');
 const [row]=id?await q<Row&{id:string;status:RequestStatus;editable:boolean}>(`select d.*,${editable} from wakaply.demand_signals d where ${owner} and d.id=$1::uuid`,id):[];
 return {organizations,row};
});
export const workspaceOverview=(user:Identity)=>scoped(user,async q=>{
 const profile=await profileQuery(q);
 const [counts]=await q<{open:string;fulfilled:string;saved:string}>(`select count(*) filter (where d.status::text in ($1,$2,$3))::text as open,
  count(*) filter (where d.status='fulfilled')::text as fulfilled,(select count(*) from wakaply.saved_reports r where ${savedScope})::text as saved
  from wakaply.demand_signals d where ${owner}`,...openRequestStatuses);
 return {profile,counts,requests:await requestsQuery(q,'','',4),saved:await savedQuery(q,4)};
});
