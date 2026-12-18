import {createHash} from 'node:crypto';
import type {SessionPayload} from './session.ts';

export function shouldRefresh(s:SessionPayload|null,now=Date.now()){
 return Boolean(s?.mode==='supabase'&&s.refresh&&!s.recovery&&s.until>now&&s.accessUntil<=now+30_000);
}
// Coalesce only overlapping exchanges in this process. No rotated credentials retained after completion.
// Across instances, Supabase owns refresh rotation and its documented concurrency/reuse semantics.
const pending=new Map<string,Promise<SessionPayload>>();
export async function rotateOnce(s:SessionPayload,exchange:(token:string)=>Promise<SessionPayload>){
 if(s.mode!=='supabase'||!s.refresh||s.recovery||s.until<=Date.now())throw new Error('Session cannot refresh');
 const key=createHash('sha256').update(s.refresh).digest('hex');
 const existing=pending.get(key);
 if(existing)return existing.then(next=>({...next,until:Math.min(s.until,next.until)}));
 if(pending.size>=128)throw new Error('Session refresh unavailable');
 const job=(async()=>{
  const next=await exchange(s.refresh!);
  if(next.mode!=='supabase'||!next.refresh||next.recovery||next.accessUntil<=Date.now())throw new Error('Invalid session refresh');
  return {...next,until:Math.min(s.until,next.until)};
 })();
 pending.set(key,job);try{return await job;}finally{if(pending.get(key)===job)pending.delete(key);}
}
