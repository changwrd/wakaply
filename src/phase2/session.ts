import {createCipheriv,createDecipheriv,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
const payload=z.object({mode:z.enum(['test','supabase']),access:z.string().min(1),refresh:z.string().optional(),until:z.number().int(),accessUntil:z.number().int(),recovery:z.boolean().optional()});
export type SessionPayload=z.infer<typeof payload>;
export const SESSION_COOKIE='wakaply_session';
export const randomToken=()=>randomBytes(32).toString('base64url');
function secret(encoded:string){const key=Buffer.from(encoded,'base64url');if(key.length!==32)throw new Error('Invalid Wakaply session configuration');return key;}
export function seal(value:SessionPayload,key:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret(key),iv);
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),ciphertext].map(b=>b.toString('base64url')).join('.');
}
export function openSession(raw:string|undefined,key:string,now=Date.now()):SessionPayload|null{
 if(!raw||raw.length>16000)return null;
 try{
  const [iv,tag,cipher,...rest]=raw.split('.').map(x=>Buffer.from(x,'base64url'));
  if(!iv||iv.length!==12||!tag||tag.length!==16||!cipher||rest.length)return null;
  const dec=createDecipheriv('aes-256-gcm',secret(key),iv);dec.setAuthTag(tag);
  const data=payload.parse(JSON.parse(Buffer.concat([dec.update(cipher),dec.final()]).toString('utf8')));
  return data.until>now?data:null;
 }catch{return null;}
}
export function hashPassword(password:string){const salt=randomBytes(16);return `${salt.toString('hex')}:${scryptSync(password,salt,64).toString('hex')}`;}
export function matchPassword(password:string,hash:string){
 const [salt,value]=hash.split(':'); const bytes=Buffer.from(value??'','hex'); if(bytes.length!==64||!/^[a-f0-9]{32}$/.test(salt))return false;
 return timingSafeEqual(bytes,scryptSync(password,Buffer.from(salt,'hex'),64));
}