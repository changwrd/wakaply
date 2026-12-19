import 'server-only';
import {scoped,type Identity} from '../phase2/db.ts';
import {tedConnector} from './ted.ts';
import {syncSource} from './sync.ts';
import type {ExternalLot,Status} from './connector.ts';

export const ted=tedConnector();
export type ExternalView={
 permitted:boolean;lastSuccess:string|null;paused:boolean;
 runs:{begun:string;day:string;state:Status|'running';imported:number;duplicates:number;excluded:number}[];
 signals:(ExternalLot&{publication:string;published:string;language:string|null;kind:'competition'|'result';
  replaces:string|null;superseded:boolean;related:string|null})[];
 interpretations:{id:string;publication:string;lot:string;profile:string;state:'pending'|'succeeded'|'failed';
  result:{theme:string;outcomeClass:string;relationship:string;relatedIndices:number[];limitations:string[];abstained:boolean}|null;
  review:'accepted'|'rejected'|null;reviewedAt:string|null;createdAt:string;finishedAt:string|null;model:string|null;
  inputTokens:number|null;outputTokens:number|null;estimatedUsd:string|null;
  related:{publication:string;cpv:string|null;country:string|null;published:string}[]}[];
};
export const readExternal=(user:Identity)=>scoped(user,async q=>
 (await q<{data:ExternalView|null}>('select wakaply.external_inspect($1) as data',ted.id))[0]?.data??null);
export const syncTed=(user:Identity,day:string)=>syncSource(ted,day,{
 begin:(source,date)=>scoped(user,async q=>(await q<{run:string|null}>('select wakaply.external_begin($1,$2::date) as run',source,date))[0].run),
 save:(run,notice)=>scoped(user,async q=>(await q<{ok:boolean}>('select wakaply.external_import($1::uuid,$2::jsonb) as ok',run,JSON.stringify(notice)))[0].ok),
 finish:(run,state,duplicates,excluded,wait)=>scoped(user,async q=>{
  await q('select wakaply.external_finish($1::uuid,$2,$3,$4,$5)',run,state,duplicates,excluded,wait);
 })
});
