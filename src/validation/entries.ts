import {z} from 'zod';
import {parseDecimal} from '../domain/numbers.ts';
import {countries,currencies} from '../domain/places.ts';
export const urgencies=['flexible','soon','month'] as const;
export const kinds=['product','item','service','problem'] as const;
export const preferences=['private','future'] as const;
const required=(max:number)=>z.string().trim().min(1,'required').max(max,'long');
const amount=z.string().trim().refine(s=>s===''||(s.length<=15&&(parseDecimal(s)??0)>0),'positive');
const common={quantity:amount,budget:amount,currency:z.string().refine(v=>currencies.includes(v),'choose'),urgency:z.enum(urgencies,{error:'choose'})};
export const needBasics=z.object({description:z.string().trim().min(10,'short').max(600,'long'),type:z.enum(kinds,{error:'choose'}),country:z.string().refine(v=>countries.includes(v),'choose'),city:required(120)});
export const needDetails=z.object({...common,additional:z.string().trim().max(900,'long'),sharing:z.enum(preferences,{error:'choose'})});
export const needSchema=needBasics.extend(needDetails.shape);
export const saleSchema=z.object({...common,requested:required(160),reason:required(300),city:required(120)});
export type Need=z.infer<typeof needSchema>;
export type Sale=z.infer<typeof saleSchema>;
export const initialNeed:Need={description:'',type:'product',country:'',city:'',quantity:'',budget:'',currency:'USD',urgency:'flexible',additional:'',sharing:'private'};
export const initialSale:Sale={requested:'',quantity:'',reason:'',budget:'',currency:'USD',city:'',urgency:'flexible'};
const stamp={id:z.string().min(1),createdAt:z.iso.datetime()};
export const storedNeeds=z.array(needSchema.extend(stamp));
export const storedSales=z.array(saleSchema.extend(stamp));
export type Issues=Partial<Record<string,'required'|'short'|'long'|'positive'|'choose'>>;
export function issuesOf(error:z.ZodError):Issues{
 const mapped:Issues={};for(const issue of error.issues){const key=String(issue.path[0]);const msg=issue.message;if(!mapped[key])mapped[key]=msg==='required'||msg==='short'||msg==='long'||msg==='positive'?msg:'choose';}return mapped;
}