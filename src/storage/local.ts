import type {EntryRepository} from '../services/ports.ts';
export const NEEDS_KEY='wakaply.needs.v1', SALES_KEY='wakaply.missed-sales.v1', DRAFT_KEY='wakaply.need-draft.v1';
export const SALE_DRAFT_KEY='wakaply.sale-draft.v1';
export function localRepository<T extends {id:string}>(store:Pick<Storage,'getItem'|'setItem'>,key:string,parse:(input:unknown)=>T[]):EntryRepository<T>{
 const list=()=>{const data=store.getItem(key);return data===null?[]:parse(JSON.parse(data));};
 const persist=(items:T[])=>{store.setItem(key,JSON.stringify(items));return items;};
 return {list,add:entry=>persist([entry,...list()]),remove:id=>persist(list().filter(e=>e.id!==id))};
}
export function stamp<T>(data:T){return {...data,id:globalThis.crypto.randomUUID(),createdAt:new Date().toISOString()};}