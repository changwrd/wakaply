export const businessSections=['overview','missed-sales','requests','recurring','insights','members','settings','missed-sales/new'] as const;
export type BusinessSection=typeof businessSections[number];
export type BusinessRole='owner'|'manager'|'contributor'|'viewer';
export const businessPath=(section:BusinessSection)=>`/workspace/business${section==='overview'?'':`/${section}`}`;
export function businessHref(section:BusinessSection,org='',query:Record<string,string>={}){
 const params=new URLSearchParams(query);params.delete('org');if(org)params.set('org',org);
 return `${businessPath(section)}${params.size?`?${params}`:''}`;
}
export function businessSection(value:string){return businessSections.find(section=>section===value);}
export function selectOrganization<T extends {id:string}>(organizations:T[],requested:string){
 return requested?organizations.find(org=>org.id===requested.toLowerCase()):organizations[0];
}
export const managesBusiness=(role:BusinessRole)=>role==='owner'||role==='manager';
export const recordsSales=(role:BusinessRole)=>role!=='viewer';
export const managesSale=(role:BusinessRole,user:string,author:string)=>managesBusiness(role)||(role==='contributor'&&user===author);
export function memberRoles(actor:BusinessRole,current:BusinessRole):readonly BusinessRole[]{
 if(actor==='owner')return ['owner','manager','contributor','viewer'];
 return actor==='manager'&&(current==='contributor'||current==='viewer')?['contributor','viewer']:[];
}
export function invitationRoles(actor:BusinessRole):readonly BusinessRole[]{
 return actor==='owner'?['manager','contributor','viewer']:actor==='manager'?['contributor','viewer']:[];
}
export function dateBound(text:string){
 if(!/^\d{4}-\d\d-\d\d$/.test(text)||text.startsWith('0000'))return '';
 const date=new Date(`${text}T00:00:00Z`);
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===text?text:'';
}
export const dateOrderValid=(start:string,end:string)=>!start||!end||start<=end;
export const validOption=<T extends string>(value:string,options:readonly T[]):T|''=>options.find(option=>option===value)??'';

// Usage and mutation errors return only to fixed workspace destinations.
export function businessMutationSection(action:string,success=false):BusinessSection|undefined{
 switch(action){
  case 'org-create':return success?'overview':'settings';
  case 'org-edit':return 'settings';
  case 'sale-save':return success?'missed-sales':'missed-sales/new';
  case 'sale-import':case 'sale-delete':case 'export':return 'missed-sales';
  case 'member':case 'invite':return 'members';
  case 'insight-analyze':case 'insight-consent':case 'insight-review':return 'insights';
 }
}
