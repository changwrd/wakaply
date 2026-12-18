import type {Query} from './db.ts';

// postgres.js infers a JSONB parameter's serializer from the server. Bind our pre-serialized JSON
// as text, then cast on the server, so it cannot be serialized into a JSON string literal again.
export function saveDemandSignal(q:Query,body:{key:string},id:string|null,importing:boolean){
 return q<{id:string}>('select wakaply.save_signal($1::text::jsonb,$2::uuid,$3::boolean) as id',JSON.stringify(body),id,importing);
}
export function writeMissedSale(q:Query,organization:string,id:string|null,body:{key:string},importing:boolean){
 return q<{id:string}>('select wakaply.write_sale($1::uuid,$2::uuid,$3::text::jsonb,$4::boolean) as id',organization,id,JSON.stringify(body),importing);
}