import {scoped,type Identity,type Query,type Row} from './db';
import type {BusinessRole} from './business-model';
import type {RequestStatus} from './workspace-model';
export type Organization={id:string;name:string;description:string;role:BusinessRole};
export type Sale=Row&{id:string;contributor_id:string;description:string;reason:string;category:'food'|'mobility'|'home'|'work'|'other';urgency:'soon'|'month'|'flexible';sale_date:string;location:string;country:string;currency:string;quantity:string|null;budget:string|null;budget_unit:'total'|'unit'|'hour'|'day';anonymized_analysis:boolean};
export type OrgRequest={id:string;description:string;location:string;country:string;category:Sale['category'];urgency:Sale['urgency'];status:RequestStatus;created_at:Date};
export type DemandGroup={representative:string;title:string;n:string;quantity:string|null;known:string;ranges:{currency:string;unit:Sale['budget_unit'];low:string;high:string}[]};
export type SaleFilters={q:string;category:string;location:string;urgency:string;start:string;end:string;match:string};
export const businessPageSize=20;
const saleOrigin='from wakaply.missed_sales m join wakaply.demand_signals d on d.id=m.signal_id';
const activeSale='m.organization_id=$1::uuid and m.deleted_at is null';
const saleFields=`m.id,d.contributor_id,d.description,d.category,d.urgency,d.currency,m.sale_date::text as sale_date,m.reason,d.budget,d.quantity,d.budget_unit,d.location,d.country,m.anonymized_analysis`;
const requestScope=`d.organization_id=$1::uuid and d.status not in ('withdrawn','fulfilled','rejected')
 and not exists(select 1 from wakaply.missed_sales m where m.signal_id=d.id)`;
const exact=(alias:string)=>`lower(regexp_replace(trim(${alias}.description),'[[:space:]]+',' ','g'))`;

export function organizations(user:Identity){
 return scoped(user,q=>q<Organization>('select id,name,description,wakaply.role_in(id) as role from wakaply.organizations where wakaply.role_in(id) is not null order by name,id'));
}
function recurring(q:Query,org:string,limit:number,offset=0){
 // PostgreSQL numeric aggregates preserve quantity and currency precision. Never combine budget units or currencies.
 return q<DemandGroup>(`with records as (
  select m.id,d.description,d.quantity,d.budget,d.currency,d.budget_unit,${exact('d')} as match_name ${saleOrigin} where ${activeSale}
 ), groups as (
  select match_name,min(id::text) as representative,min(description) as title,count(*) as n,sum(quantity)::text as quantity,count(quantity)::text as known
   from records group by match_name having count(*)>1 order by count(*) desc,match_name limit $2::int offset $3::int
 ), ranges as (
  select records.match_name,currency,budget_unit,min(budget)::text as low,max(budget)::text as high
   from records join groups using(match_name) where budget is not null group by records.match_name,currency,budget_unit
 ) select g.representative,g.title,g.n::text,g.quantity,g.known,coalesce((select jsonb_agg(jsonb_build_object('currency',r.currency,'unit',r.budget_unit,'low',r.low,'high',r.high) order by r.currency,r.budget_unit) from ranges r where r.match_name=g.match_name),'[]'::jsonb) as ranges
 from groups g order by g.n desc,g.match_name`,org,limit,offset);
}
export const businessDemand=(user:Identity,org:string,page:number)=>scoped(user,q=>recurring(q,org,businessPageSize+1,(page-1)*businessPageSize));
export const businessOverview=(user:Identity,org:string)=>scoped(user,async q=>{
 const [counts]=await q<{sales:string;requests:string;repeat:string}>(`select (select count(*) ${saleOrigin} where ${activeSale})::text as sales,
  (select count(*) from wakaply.demand_signals d where ${requestScope})::text as requests,
  (select count(*) from (select ${exact('d')} ${saleOrigin} where ${activeSale} group by 1 having count(*)>1) g)::text as repeat`,org);
 const recent=await q<Sale>(`select ${saleFields} ${saleOrigin} where ${activeSale} order by m.sale_date desc,m.created_at desc,m.id desc limit 4`,org);
 return {counts,recent,repeat:await recurring(q,org,4)};
});
export function businessSales(user:Identity,org:string,filters:SaleFilters,page:number){
 return scoped(user,async q=>{
  const rows=await q<Sale>(`select ${saleFields} ${saleOrigin} where ${activeSale}
   and ($2='' or strpos(lower(d.description||' '||m.reason||' '||d.location),lower($2))>0)
   and ($3='' or d.category=$3) and ($4='' or strpos(lower(d.location),lower($4))>0) and ($5='' or d.urgency=$5)
   and (nullif($6,'')::date is null or m.sale_date>=nullif($6,'')::date) and (nullif($7,'')::date is null or m.sale_date<=nullif($7,'')::date)
   and (nullif($8,'')::uuid is null or ${exact('d')}=(select ${exact('target')} from wakaply.missed_sales anchor
     join wakaply.demand_signals target on target.id=anchor.signal_id where anchor.id=nullif($8,'')::uuid and anchor.organization_id=m.organization_id and anchor.deleted_at is null))
   order by m.sale_date desc,m.created_at desc,m.id desc limit $9::int offset $10::int`,org,filters.q,filters.category,filters.location,filters.urgency,filters.start,filters.end,filters.match,businessPageSize+1,(page-1)*businessPageSize);
  return rows;
 });
}
export function businessRequests(user:Identity,org:string,{q:term,category,status,location}:{q:string;category:string;status:string;location:string},page:number){
 return scoped(user,q=>q<OrgRequest>(`select d.id,d.description,d.location,d.country,d.category,d.urgency,d.status,d.created_at from wakaply.demand_signals d where ${requestScope}
  and ($2='' or strpos(lower(d.description||' '||d.location),lower($2))>0) and ($3='' or d.category=$3)
  and ($4='' or d.status::text=$4) and ($5='' or strpos(lower(d.location),lower($5))>0)
  order by d.created_at desc,d.id desc limit $6::int offset $7::int`,org,term,category,status,location,businessPageSize+1,(page-1)*businessPageSize));
}
export const saleEditorData=(user:Identity,org:string,id:string)=>scoped(user,async q=>{
 const [row]=id?await q<Row&{id:string;contributor_id:string}>(`select d.*,m.id,m.reason,m.sale_date::text as sale_date,m.anonymized_analysis ${saleOrigin}
  where ${activeSale} and m.id=$2::uuid`,org,id):[];
 return row;
});
export const importedSales=(user:Identity,org:string)=>scoped(user,q=>q<{client_key:string}>(`select d.client_key ${saleOrigin} join wakaply.data_sources s on s.id=d.source_id
  where m.organization_id=$1::uuid and d.contributor_id=wakaply.actor() and s.code='device_import'`,org).then(rows=>rows.map(row=>row.client_key)));
export const businessMembers=(user:Identity,org:string,canManage:boolean)=>scoped(user,async q=>{
 const members=await q<{user_id:string;display_name:string;role:BusinessRole}>('select * from wakaply.member_directory($1::uuid)',org);
 const invites=canManage?await q<{id:string;email:string;role:BusinessRole;expires_at:Date}>('select id,email,role,expires_at from wakaply.invitations where organization_id=$1::uuid and accepted_at is null and expires_at>now() order by expires_at limit 30',org):[];
 return {members,invites};
});