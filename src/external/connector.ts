import {z} from 'zod';

// This contract is server-side. A connector cannot nominate an arbitrary URL
// for the sync service to fetch, or publish/hand off records to an AI pipeline.
export const publicationId=z.string().regex(/^\d{1,8}-20\d{2}$/);
export const reference=z.union([publicationId,z.string().regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[0-9]{2}$/)]);
export const outcome=z.enum(['request','no_submissions','unsuccessful','awarded','pending','cancelled','unclear']);
export const lotSchema=z.strictObject({
 lot:z.string().regex(/^LOT-\d{4}$/).nullable(),outcome,
 reason:z.enum(['no-rece','all-rej','chan-need','ins-fund','no-signed','one-admis','other','rev-body','rev-buyer','tch-pr-error','cancel','cancel-intent','susp-review']).nullable(),
 cpv:z.string().regex(/^\d{8}$/).nullable(),country:z.string().regex(/^[A-Z]{3}$/).nullable(),
 region:z.string().regex(/^[A-Z]{2}[A-Z0-9]{1,3}$/).nullable(),
 deadline:z.iso.date().nullable(),
 estimate:z.string().regex(/^\d{1,18}(?:\.\d{1,8})?$/).nullable(),
 currency:z.string().regex(/^[A-Z]{3}$/).nullable(),
}).refine(l=>(l.estimate===null)===(l.currency===null));
export const noticeSchema=z.strictObject({
 publication:publicationId,identifier:z.uuid().nullable(),version:z.number().int().min(1).max(99).nullable(),procedure:z.uuid().nullable(),
 published:z.iso.date(),language:z.string().regex(/^[A-Z]{3}$/).nullable(),
 kind:z.enum(['competition','result']),replaces:reference.nullable(),
 lots:z.array(lotSchema).min(1).max(100)
}).refine(n=>new Set(n.lots.map(l=>l.lot)).size===n.lots.length);
export type ExternalNotice=z.infer<typeof noticeSchema>;
export type ExternalLot=ExternalNotice['lots'][number];
export const statuses=['completed','bounded','rate_limited','timeout','unavailable','malformed'] as const;
export type Status=typeof statuses[number];
export class SourceFailure extends Error{
 readonly code:Exclude<Status,'completed'|'bounded'>;
 readonly wait:number;
 constructor(code:SourceFailure['code'],wait=0){super(code);this.code=code;this.wait=wait;}
}
export type SyncContext={day:string;signal:AbortSignal;seen:Set<string>;stats:{excluded:number;duplicates:number};bounded:boolean};
export interface Connector{
 readonly id:string;
 readonly attribution:string;
 readonly officialUrl:string;
 readonly termsUrl:string;
 readonly coverage:string;
 readonly permissions:{readonly privateMetadata:true;readonly redistribution:false;readonly externalAI:false};
 readonly limits:{readonly pageSize:number;readonly pagesPerQuery:number;readonly maxNotices:number};
 enabled(env?:NodeJS.ProcessEnv):boolean;
 noticeUrl(id:string):string;
 scan(context:SyncContext):AsyncGenerator<ExternalNotice>;
}
