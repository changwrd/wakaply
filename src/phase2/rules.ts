import {createHash} from 'node:crypto';
import {z} from 'zod';
import {countries,currencies} from '../domain/places.ts';
import {parseDecimal} from '../domain/numbers.ts';
import {locales} from '../i18n/locales.ts';
export const isUuid=(s:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
export const text=(min:number,max:number)=>z.string().trim().min(min).max(max);
export const uuid=z.string().refine(isUuid);
export const email=z.email().max(254).transform(s=>s.toLowerCase());
export const password=z.string().min(12).max(128);
export const role=z.enum(['owner','manager','contributor','viewer']);
export const categories=['food','mobility','home','work','other'] as const;
export const budgets=['total','unit','hour','day'] as const;
export const kinds=['product','item','service','problem'] as const;
export const urgencies=['flexible','soon','month'] as const;
export const visibilities=['private','organization','public'] as const;
const amount=z.string().max(20).transform((value,ctx)=>{
 if(!value.trim())return '';
 const number=parseDecimal(value); if(number===null||number<.0001||number>=1e11||Number(number.toFixed(4))!==number){ctx.addIssue({code:'custom',message:'invalidAmount'});return z.NEVER;}
 return number.toFixed(4);
});
const base={key:uuid,category:z.enum(categories),kind:z.enum(kinds),country:z.string().refine(value=>countries.includes(value)),
 location:text(1,120),quantity:amount,budget:amount,currency:z.string().refine(value=>currencies.includes(value)),budgetUnit:z.enum(budgets),urgency:z.enum(urgencies),language:z.enum(locales)};
const hasContact=(value:string)=>/(?:[\w.%+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|www\.|\+?(?:\d[\s().-]*){7,})/i.test(value);
export const signalInput=z.object({...base,description:text(10,600),visibility:z.enum(visibilities),organization:z.union([uuid,z.literal('')]),processing:z.boolean(),sharing:z.boolean()}).superRefine((input,ctx)=>{
 if(input.visibility==='public'&&(!input.processing||!input.sharing))ctx.addIssue({code:'custom',message:'consentRequired'});
 if(input.visibility==='public'&&(hasContact(input.description)||hasContact(input.location)))ctx.addIssue({code:'custom',message:'noContact'});
 if((input.visibility==='organization')!==Boolean(input.organization))ctx.addIssue({code:'custom',message:'chooseOrg'});
});
export const saleInput=z.object({...base,description:text(1,600),reason:text(1,300),date:z.iso.date(),anonymized:z.boolean()}).superRefine((input,ctx)=>{
 if([input.description,input.location,input.reason].some(hasContact))ctx.addIssue({code:'custom',message:'noContact'});
});
export const inviteToken=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export function dataFromForm(data:FormData){
 const get=(name:string)=>{const v=data.get(name);return typeof v==='string'?v:'';};
 const fields=(names:string[])=>Object.fromEntries(names.map(name=>[name,get(name)]));
 return {get,fields,list:(name:string)=>data.getAll(name).filter((v):v is string=>typeof v==='string'),checked:(name:string)=>get(name)==='on'};
}
export function importKey(group:string,key:string){
 const h=digest(`wakaply-device-v1\0${group}\0${key}`);
 return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
}
export function csvCell(value:unknown){
 let safe=value===null||value===undefined?'':String(value);
 if(/^[\s\uFEFF\u200B]*[=+\-@\t\r\n]/.test(safe)||/^[\t\r\n]/.test(safe))safe="'"+safe;
 return `"${safe.replaceAll('"','""')}"`;
}
export function legalOrigin(origin:string|null,expected:string){return Boolean(origin&&origin===expected&&new URL(expected).origin===expected);}
