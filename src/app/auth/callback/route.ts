import {googleCallback} from '@/phase2/google-routes';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=googleCallback;
// Do not let the framework's automatic HEAD handling spend a one-time code.
export function HEAD(){
 return new Response(null,{status:405,headers:{Allow:'GET','Cache-Control':'private, no-store'}});
}