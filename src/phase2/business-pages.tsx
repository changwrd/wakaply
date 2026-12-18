import {notFound,redirect} from 'next/navigation';
import {Link} from '@/i18n/routing';
import type {Locale} from '@/i18n/locales';
import {countFormat,countryName,dateFormat} from '@/services/explore';
import {workspaceIdentity} from './workspace-data';
import type {Identity} from './db';
import {organizations,businessMembers,businessOverview,businessDemand,businessRequests,businessSales,saleEditorData,importedSales,businessPageSize,type Organization} from './business-data';
import {businessHref,businessPath,selectOrganization,managesBusiness,recordsSales,managesSale,memberRoles,invitationRoles,dateBound,dateOrderValid,validOption,type BusinessSection} from './business-model';
import {openRequestStatuses,pageIndex} from './workspace-model';
import {textFor} from './copy';
import {categories,isUuid,urgencies} from './rules';
import {Button,Field,ModeNote,Note,param,type Search} from './ui';
import {Editor} from './editor';
import {DeviceImport} from './device-import';
import {DraftCompletion} from './draft-completion';
import {flashRead} from './auth';
import {DemandInsights} from '@/insights/page';
import {dashboardText} from '@/insights/copy';
import {BusinessFrame,BusinessHeading,BusinessEmpty,BusinessMeta,BusinessPageLinks,SaleRows,DemandRows,BusinessUnavailable} from './business-ui';

type Context={locale:Locale;user:Identity;org:Organization;search:Search};
const read=(search:Search,key:string)=>param(search,key).trim();
const limit=(search:Search,key:string)=>read(search,key).slice(0,100);
export async function BusinessPage({locale,section,search}:{locale:Locale;section:BusinessSection;search:Search}){
 const t=textFor(locale),user=await workspaceIdentity(locale);
 if(!user)return <section className="wrap page-section phase-page"><h1>{t('team')}</h1><ModeNote locale={locale}/></section>;
 const list=await organizations(user).catch(()=>null);
 if(!list)return <section className="wrap page-section phase-page"><h1>{t('team')}</h1><BusinessUnavailable locale={locale}/></section>;
 const wanted=read(search,'org'),org=selectOrganization(list,wanted);
 if(wanted&&!org)return <BusinessFrame locale={locale} section={section} organizations={list}><Note locale={locale} state="forbidden"/><Link className="text-link" href={businessHref('overview')}>{t('overview')}</Link></BusinessFrame>;
 const legacy=read(search,'edit');
 if(section==='overview'&&org&&isUuid(legacy))redirect(`/${locale}${businessHref('missed-sales/new',org.id,{edit:legacy})}`);
 const props=org?{locale,user,org,search}:null;
 return <BusinessFrame locale={locale} section={section} org={org} organizations={list} view={param(search,'view')}>
  {!(section==='insights'&&param(search,'state')==='done'&&['confirmed','suggested','revoked'].includes(param(search,'feedback')))&&<Note locale={locale} state={param(search,'state')}/>}
  {!props?<>
   <BusinessEmpty title={t('businessWelcome')} detail={t('businessWhy')}>
    {section!=='settings'&&<Link className="button primary" href={businessHref('settings')}>{t('createOrg')}</Link>}
   </BusinessEmpty>
   {section==='settings'&&<OrganizationSettings locale={locale}/>}
  </>:section==='overview'?<Overview {...props}/>:section==='missed-sales'?<Sales {...props}/>:section==='missed-sales/new'?<SaleEditor {...props}/>:section==='requests'?<Requests {...props}/>:section==='recurring'?<Recurring {...props}/>:section==='insights'?<DemandInsights {...props}/>:section==='members'?<Members {...props}/>:<OrganizationSettings locale={locale} org={org}/>}
 </BusinessFrame>;
}

async function Overview({locale,user,org}:Context){
 const t=textFor(locale),data=await businessOverview(user,org.id).catch(()=>null);
 return <><BusinessHeading title={t('overview')} detail={org.description||t('businessWhy')}><div className="actions">
  {recordsSales(org.role)&&<Link className="button primary" href={businessHref('missed-sales/new',org.id)}>{t('recordSale')}</Link>}
  <Link className="button secondary" href={businessHref('members',org.id)}>{t('members')}</Link></div></BusinessHeading>
  {!data?<BusinessUnavailable locale={locale}/>:<>
   <dl className="workspace-counts">{([['missed',data.counts.sales],['customerRequests',data.counts.requests],['repeat',data.counts.repeat]] as const).map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd>{countFormat(locale,Number(value))}</dd></div>)}</dl>
   <div className="workspace-overview"><section className="workspace-panel"><div className="workspace-panel-head"><h2>{t('recentSales')}</h2><Link className="text-link" href={businessHref('missed-sales',org.id)}>{t('viewSales')}</Link></div>
    {data.recent.length?<SaleRows items={data.recent} locale={locale} org={org.id} user={user.id} role={org.role} compact/>:<BusinessEmpty title={t('emptySales')} detail={t('businessWhy')}/>}
   </section><section className="workspace-panel"><div className="workspace-panel-head"><h2>{t('repeat')}</h2><Link className="text-link" href={businessHref('recurring',org.id)}>{t('viewRecurring')}</Link></div>
    {data.repeat.length?<DemandRows rows={data.repeat} locale={locale} org={org.id} compact/>:<BusinessEmpty title={t('emptyRecurring')} detail={t('matchingNote')}/>}
   </section></div>
  </>}
 </>;
}

async function Sales({locale,user,org,search}:Context){
 const t=textFor(locale),writer=recordsSales(org.role),page=pageIndex(param(search,'page')),match=read(search,'match');
 const filters={q:limit(search,'q'),category:validOption(read(search,'category'),categories),location:limit(search,'location'),urgency:validOption(read(search,'urgency'),urgencies),start:dateBound(read(search,'start')),end:dateBound(read(search,'end')),match:isUuid(match)?match:''};
 const dates=dateOrderValid(filters.start,filters.end),data=dates?await businessSales(user,org.id,filters,page).catch(()=>null):null;
 const imports=writer?await importedSales(user,org.id).catch(()=>null):null;
 return <><DraftCompletion viewer={user.id} completed={read(search,'completed')}/>
  <BusinessHeading title={t('missed')} detail={t('businessWhy')}><div className="actions">
   {writer&&<Link className="button primary" href={businessHref('missed-sales/new',org.id)}>{t('recordSale')}</Link>}
   {managesBusiness(org.role)&&<form action="/api/wakaply/export" method="post"><BusinessMeta locale={locale} org={org.id}/><Button>{t('export')}</Button></form>}
  </div></BusinessHeading>
  <form className="workspace-filters phase-filters" action={`/${locale}${businessPath('missed-sales')}`} method="get">
   <input type="hidden" name="org" value={org.id}/>{filters.match&&<input type="hidden" name="match" value={filters.match}/>}
   <Field name="q" type="search" value={filters.q} label={t('searchSales')} max={100} optional/>
   <Field name="category" label={t('category')} value={filters.category} optional><option value="">{t('all')}</option>{categories.map(v=><option key={v} value={v}>{t(v)}</option>)}</Field>
   <Field name="location" label={t('location')} value={filters.location} max={100} optional/>
   <Field name="urgency" label={t('urgency')} value={filters.urgency} optional><option value="">{t('all')}</option>{urgencies.map(v=><option key={v} value={v}>{t(v)}</option>)}</Field>
   <Field name="start" type="date" label={t('dateFrom')} value={filters.start} optional/><Field name="end" type="date" label={t('dateThrough')} value={filters.end} optional/>
   <Button>{t('applyFilters')}</Button><Link className="text-link" href={businessHref('missed-sales',org.id)}>{t('clear')}</Link>
  </form>
  {filters.match&&<p className="notice">{t('supportingFilter')}</p>}
  {!dates?<p className="notice" role="alert">{t('invalidDates')}</p>:!data?<BusinessUnavailable locale={locale}/>:data.length?<>
   <SaleRows items={data.slice(0,businessPageSize)} locale={locale} org={org.id} user={user.id} role={org.role}/>
   <BusinessPageLinks section="missed-sales" locale={locale} org={org.id} params={filters} page={page} more={data.length>businessPageSize}/>
  </>:<BusinessEmpty title={Object.values(filters).some(Boolean)?t('emptyBusinessSearch'):t('emptySales')} detail={Object.values(filters).some(Boolean)?t('emptyDesc'):t('businessWhy')}/>}
  {imports&&<DeviceImport key={org.id} locale={locale} org={org.id} existing={imports}/>}
 </>;
}

async function SaleEditor({locale,user,org,search}:Context){
 const t=textFor(locale),id=read(search,'edit');
 if(!recordsSales(org.role))return <><BusinessHeading title={t('missed')}/><p className="notice" role="alert">{t('businessReadOnly')}</p><Link className="text-link" href={businessHref('missed-sales',org.id)}>{t('viewSales')}</Link></>;
 if(id&&!isUuid(id))notFound();
 let row;try{row=await saleEditorData(user,org.id,id);}catch{return <BusinessUnavailable locale={locale}/>;}
 if(id&&(!row||!managesSale(org.role,user.id,row.contributor_id)))notFound();
 const back=Boolean(id&&read(search,'back')==='insights');
 return <><BusinessHeading title={t(id?'editSale':'recordSale')} detail={t('businessWhy')}><Link className="text-link" href={back?businessHref('insights',org.id,{view:'consent',sale:id}):businessHref('missed-sales',org.id)}>{back?dashboardText(locale,'back'):t('viewSales')}</Link></BusinessHeading>
  <div className="workspace-editor"><Editor key={`${org.id}:${row?.id??'new'}`} locale={locale} organization={org.id} row={row} viewer={user.id} backToInsights={back}/></div>
 </>;
}

async function Requests({locale,user,org,search}:Context){
 const t=textFor(locale),page=pageIndex(param(search,'page'));
 const filters={q:limit(search,'q'),category:validOption(read(search,'category'),categories),status:validOption(read(search,'status'),openRequestStatuses),location:limit(search,'location')};
 const data=await businessRequests(user,org.id,filters,page).catch(()=>null);
 return <><BusinessHeading title={t('customerRequests')} detail={t('orgRequestsNote')}/>
  <form className="workspace-filters phase-filters" action={`/${locale}${businessPath('requests')}`} method="get">
   <input name="org" type="hidden" value={org.id}/><Field name="q" label={t('searchRequests')} type="search" value={filters.q} max={100} optional/>
   <Field name="category" label={t('category')} value={filters.category} optional><option value="">{t('all')}</option>{categories.map(v=><option key={v} value={v}>{t(v)}</option>)}</Field>
   <Field name="status" label={t('requestStatus')} value={filters.status} optional><option value="">{t('all')}</option>{openRequestStatuses.map(v=><option key={v} value={v}>{t(v)}</option>)}</Field>
   <Field name="location" label={t('location')} value={filters.location} max={100} optional/><Button>{t('applyFilters')}</Button><Link className="text-link" href={businessHref('requests',org.id)}>{t('clear')}</Link>
  </form>
  {!data?<BusinessUnavailable locale={locale}/>:data.length?<><div className="business-ledger">{data.slice(0,businessPageSize).map(item=><article className="workspace-record" key={item.id}>
   <div className="workspace-record-head"><h3 dir="auto">{item.description}</h3><span className="tag">{t(item.status)}</span></div>
   <p><bdi>{item.location}</bdi>, {countryName(locale,item.country)} · {t(item.category)} · {dateFormat(locale,String(item.created_at))} · {t(item.urgency)}</p>
  </article>)}</div><BusinessPageLinks locale={locale} section="requests" org={org.id} params={filters} page={page} more={data.length>businessPageSize}/></>:<BusinessEmpty title={Object.values(filters).some(Boolean)?t('emptyBusinessSearch'):t('emptyRequestsTitle')} detail={Object.values(filters).some(Boolean)?t('emptyDesc'):t('orgRequestsNote')}/>}
 </>;
}

async function Recurring({locale,user,org,search}:Context){
 const t=textFor(locale),page=pageIndex(param(search,'page')),rows=await businessDemand(user,org.id,page).catch(()=>null);
 return <><BusinessHeading title={t('repeat')} detail={t('matchingNote')}/>
  {!rows?<BusinessUnavailable locale={locale}/>:rows.length?<><DemandRows rows={rows.slice(0,businessPageSize)} locale={locale} org={org.id}/><BusinessPageLinks section="recurring" locale={locale} org={org.id} page={page} more={rows.length>businessPageSize}/></>:
   <BusinessEmpty title={t('emptyRecurring')} detail={t('businessWhy')}><Link className="text-link" href={businessHref('missed-sales',org.id)}>{t('viewSales')}</Link></BusinessEmpty>}
 </>;
}

async function Members({locale,user,org}:Context){
 const t=textFor(locale),canManage=managesBusiness(org.role),data=await businessMembers(user,org.id,canManage).catch(()=>null);
 if(!data)return <BusinessUnavailable locale={locale}/>;
 const soleOwner=data.members.filter(row=>row.role==='owner').length===1;
 const secret=canManage?await flashRead(`invite:${org.id}`):'';
 const invite=secret?`${process.env.WAKAPLY_ORIGIN}/${locale}/account/invite?token=${encodeURIComponent(secret)}`:'';
 const roles=invitationRoles(org.role);
 return <><BusinessHeading title={t('members')} detail={t(canManage?'membersNote':'membersViewOnly')}/>
  <div className="workspace-profile"><div className="workspace-panel business-ledger">{data.members.map(row=>{
   const allowed=memberRoles(org.role,row.role),protectedOwner=soleOwner&&row.role==='owner';
   return <article className="workspace-record" key={row.user_id}><div className="workspace-record-head"><h3 dir="auto">{row.display_name||row.user_id.slice(0,8)}</h3><span className="tag">{t(row.role)}</span></div>
    {allowed.length>0&&(protectedOwner?<p>{t('lastOwnerNote')}</p>:<form method="post" action="/api/wakaply/member" className="phase-member">
     <BusinessMeta locale={locale} org={org.id}/><input name="member" type="hidden" value={row.user_id}/>
     <Field name="role" label={t('role')} value={row.role}>{allowed.map(role=><option key={role} value={role}>{t(role)}</option>)}</Field>
     <Button>{t('saveChanges')}</Button><button className="text-link" name="op" value="remove">{t('del')}</button>
    </form>)}
   </article>;
  })}</div>
  {canManage&&<section className="workspace-panel phase-form"><h2>{t('inviteMembers')}</h2><form method="post" action="/api/wakaply/invite" className="phase-form">
   <BusinessMeta locale={locale} org={org.id}/><Field name="email" type="email" label={t('email')} max={254}/>
   <Field name="role" label={t('role')} value="viewer">{roles.map(role=><option key={role} value={role}>{t(role)}</option>)}</Field><Button>{t('invite')}</Button>
  </form>{invite&&<div className="notice"><p>{t('invited')} <a dir="ltr" href={invite}>{invite}</a></p></div>}
   {data.invites.map(row=><p key={row.id} className="phase-row"><bdi>{row.email}</bdi> · {t(row.role)} · {dateFormat(locale,String(row.expires_at))}</p>)}
  </section>}</div>
 </>;
}

function OrganizationSettings({locale,org}:{locale:Locale;org?:Organization}){
 const t=textFor(locale),canManage=org&&managesBusiness(org.role);
 return <><BusinessHeading title={t('businessSettings')}/><div className="workspace-profile">
  {org&&(canManage?<form method="post" action="/api/wakaply/org-edit" className="workspace-panel phase-form"><h2>{t('businessProfile')}</h2><BusinessMeta locale={locale} org={org.id}/>
   <Field name="name" label={t('orgName')} value={org.name} max={120} minLength={2}/><Field name="about" label={t('details')} value={org.description} area optional/><Button primary>{t('saveChanges')}</Button>
  </form>:<section className="workspace-panel phase-form"><h2>{t('businessProfile')}</h2><p dir="auto">{org.name}</p><p dir="auto">{org.description}</p><p>{t('settingsViewOnly')}</p></section>)}
  <form method="post" action="/api/wakaply/org-create" className="workspace-panel phase-form"><h2>{t('createOrg')}</h2><BusinessMeta locale={locale}/>
   <Field name="name" label={t('orgName')} max={120} minLength={2}/><Field name="about" label={t('details')} area optional/><Button primary>{t('createOrg')}</Button>
  </form>
 </div></>;
}
