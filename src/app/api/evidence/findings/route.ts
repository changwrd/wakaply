import {evidenceFindingsResponse} from '@/evidence/http';

export const dynamic='force-dynamic';
export const runtime='nodejs';

export async function GET(){
 // No filter, pagination, lookup, or diagnostic query can reveal a suppressed cell.
 return evidenceFindingsResponse();
}
