import {scoped,type Identity} from '../phase2/db.ts';
import type {OwnerEvidence,AdminEvidence} from './model.ts';
export const publicEvidenceEnabled=()=>process.env.WAKAPLY_PUBLIC_EVIDENCE_ENABLED==='on';
export const ownerEvidence=(user:Identity,id:string)=>scoped(user,async q=>(await q<{data:OwnerEvidence}>(
 'select wakaply.evidence_owner($1::uuid) as data',id))[0].data);
export const reviewEvidence=(user:Identity,state:string)=>scoped(user,async q=>(await q<{data:AdminEvidence}>(
 'select wakaply.evidence_admin($1::text) as data',state))[0].data);
export const publicEvidenceFeed=()=>scoped(null,async q=>(await q<{data:Record<string,unknown>}>(
 'select wakaply.evidence_public() as data')).map(r=>r.data));
