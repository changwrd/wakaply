import {createHmac} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {z} from 'zod';
export const mfaSetupCookie='wakaply_mfa_setup';
export const setupShape=z.object({actor:z.uuid(),id:z.uuid(),secret:z.string().regex(/^[A-Z2-7]{16,128}={0,6}$/),
 qr:z.string().max(2200).optional()});
export const factorHandle=(key:string,actor:string,factor:string)=>createHmac('sha256',Buffer.from(key,'base64url'))
 .update(`wakaply-mfa-choice\0${actor}\0${factor}`).digest('base64url');
export function safeFactorName(name:string|null|undefined){
 const clean=name?.trim().replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,80);
 return clean&&!/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/i.test(clean)?clean:null;
}
const maxSvg=32000;
export function packEnrollmentQr(raw:string|undefined|null){
 if(!raw||raw.length>maxSvg*3)return;
 try{
  const svg=raw.startsWith('data:image/svg+xml;base64,')?Buffer.from(raw.slice(26),'base64').toString('utf8'):
   raw.startsWith('data:image/svg+xml;utf8,')?decodeURIComponent(raw.slice(24)):
   raw.startsWith('data:image/svg+xml;utf-8,')?decodeURIComponent(raw.slice(25)):
   raw.startsWith('data:image/svg+xml,')?decodeURIComponent(raw.slice(19)):raw;
  if(!svg.trimStart().startsWith('<svg')||Buffer.byteLength(svg)>maxSvg)return;
  const compressed=deflateRawSync(svg).toString('base64url');
  return compressed.length<=2200?compressed:undefined;
 }catch{return;}
}
export function enrollmentQrSource(packed:string|undefined){
 if(!packed)return;
 try{
  const svg=inflateRawSync(Buffer.from(packed,'base64url'),{maxOutputLength:maxSvg});
  // Image context only, never inline SVG markup or a remote URL.
  return `data:image/svg+xml;base64,${svg.toString('base64')}`;
 }catch{return;}
}
