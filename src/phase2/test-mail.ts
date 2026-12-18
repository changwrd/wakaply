import {openSession,seal} from './session.ts';

export const testMailCookie={verify:'wakaply_test_verify',reset:'wakaply_test_reset'} as const;
export type TestMailPurpose=keyof typeof testMailCookie;
const validToken=/^[A-Za-z0-9_-]{43}$/;
const prefix=(purpose:TestMailPurpose)=>`test-mail:${purpose}:`;

export function sealTestMail(purpose:TestMailPurpose,token:string,key:string,now=Date.now()){
 if(!validToken.test(token))throw Error('Invalid test mail payload');
 const until=now+120_000;
 return {value:seal({mode:'test',access:prefix(purpose)+token,until,accessUntil:until},key),expires:new Date(until)};
}
export function openTestMail(purpose:TestMailPurpose,value:string|undefined,key:string,now=Date.now()){
 const payload=openSession(value,key,now),expected=prefix(purpose);
 if(payload?.mode!=='test'||!payload.access.startsWith(expected))return '';
 const token=payload.access.slice(expected.length);
 return validToken.test(token)?token:'';
}