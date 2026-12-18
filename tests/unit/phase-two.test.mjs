import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openSession,seal,randomToken,hashPassword,matchPassword} from '../../src/phase2/session.ts';
import {signalInput,saleInput,importKey,csvCell,legalOrigin} from '../../src/phase2/rules.ts';
import {textFor} from '../../src/phase2/copy.ts';
import {locales} from '../../src/i18n/locales.ts';
import {businessHref,businessSection,selectOrganization,businessMutationSection,managesSale,invitationRoles,memberRoles,dateBound,dateOrderValid,validOption} from '../../src/phase2/business-model.ts';
import {workspaceActive,requestFilter,pageIndex,canEditRequest,requestDisposition,initials} from '../../src/phase2/workspace-model.ts';
import {openTestMail,sealTestMail,testMailCookie} from '../../src/phase2/test-mail.ts';
const fields={key:randomUUID(),description:'I need affordable cold storage',kind:'service',category:'food',country:'NG',location:'Lagos',quantity:'٢',budget:'1500,25',currency:'NGN',budgetUnit:'total',urgency:'soon',language:'en'};
test('public requests require both explicit consents and refuse contact data',()=>{
 const entry={...fields,visibility:'public',organization:'',processing:true,sharing:true};
 assert.equal(signalInput.parse(entry).quantity,'2.0000');assert.equal(signalInput.parse(entry).budget,'1500.2500');
 assert.equal(signalInput.safeParse({...entry,sharing:false}).success,false);
 assert.equal(signalInput.safeParse({...entry,processing:false}).success,false);
 for(const contact of ['send it to me@example.org','https://example.org','call me at +234 802 555 0199'])assert.equal(signalInput.safeParse({...entry,description:contact}).success,false);
 assert.equal(signalInput.safeParse({...entry,visibility:'organization'}).success,false);
 assert.equal(signalInput.safeParse({...entry,visibility:'private',processing:false,sharing:false}).success,true);
});
test('missed sales reject contact data and validate dates and amounts',()=>{
 const entry={...fields,reason:'Not in stock',date:'2026-12-16',anonymized:false};assert.ok(saleInput.safeParse(entry).success);
 assert.equal(saleInput.safeParse({...entry,reason:'Ask me at test@example.org'}).success,false);
 assert.equal(saleInput.safeParse({...entry,date:'2026-02-30'}).success,false);
 assert.equal(saleInput.safeParse({...entry,budget:'-5'}).success,false);
});
test('encrypted sessions reject tampering, another key, and expiration',()=>{
 const key=randomToken(), now=1234;const session={mode:'test',access:'test-account:0',until:now+1000,accessUntil:now+500};const data=seal(session,key);
 assert.deepEqual(openSession(data,key,now),session);assert.notEqual(data,seal(session,key));
 const parts=data.split('.');parts[1]=(parts[1].startsWith('A')?'B':'A')+parts[1].slice(1);
 assert.equal(openSession(parts.join('.'),key,now),null);assert.equal(openSession(data,randomToken(),now),null);assert.equal(openSession(data,key,now+1000),null);
});
test('test password hashing is salted and never stores the original password',()=>{
 const pass='a sufficiently long secret';const first=hashPassword(pass);assert.notEqual(first,hashPassword(pass));assert.ok(!first.includes(pass));assert.ok(matchPassword(pass,first));assert.ok(!matchPassword('incorrect',first));
});
test('device deduplication keys are stable across imports and separate by destination',()=>{
 const id=randomUUID();assert.equal(importKey('need',id),importKey('need',id));assert.notEqual(importKey('need',id),importKey(randomUUID(),id));
});
test('restricted origin validation and spreadsheet-safe export cells',()=>{
 assert.equal(legalOrigin('http://localhost:3001','http://localhost:3001'),true);
 for(const origin of [null,'https://other.example','http://localhost:3000','null'])assert.equal(legalOrigin(origin,'http://localhost:3001'),false);
 assert.equal(csvCell('=SUM(A1:A2)'),`"'=SUM(A1:A2)"`);assert.equal(csvCell('first,"second"'),`"first,""second"""`);
});
test('Phase 2 interface copy is localized in all nine languages',()=>{
 for(const locale of locales){const t=textFor(locale);for(const key of ['signup','signin','personal','team','admin','lastOwner','liveNote','consentRequired','importConsent','audit','applyFilters']){
  assert.ok(t(key)?.trim(),`${locale}:${key}`);if(locale!=='en'&&key!=='admin')assert.notEqual(t(key),textFor('en')(key));
 }}
});
import {saveDemandSignal,writeMissedSale} from '../../src/phase2/demand-writes.ts';
test('all demand writes bind JSON as text and keep the same key on retry',async()=>{
 const captured=[];
 const query=async(statement,...params)=>{captured.push({statement,params});return [{id:fields.key}];};
 const org=randomUUID();
 for(const importing of [false,true]){
  const request={...fields,key:importing?importKey('need',fields.key):fields.key};
  const sale={...fields,key:importing?importKey(org,fields.key):fields.key};
  await saveDemandSignal(query,request,null,importing);await saveDemandSignal(query,request,null,importing);
  await writeMissedSale(query,org,null,sale,importing);await writeMissedSale(query,org,null,sale,importing);
  const [save,retry,sell,resell]=captured.splice(0);
  assert.deepEqual(save,retry);assert.deepEqual(sell,resell);
  assert.match(save.statement,/\$1::text::jsonb/);assert.match(sell.statement,/\$3::text::jsonb/);
  assert.equal(JSON.parse(save.params[0]).key,request.key);assert.equal(JSON.parse(sell.params[2]).key,sale.key);
 }
});
test('test mail previews are purpose-specific, encrypted, validated and short-lived',()=>{
 const key=randomToken(),verification=randomToken(),recovery=randomToken(),now=1000;
 const signup=sealTestMail('verify',verification,key,now),reset=sealTestMail('reset',recovery,key,now);
 assert.notEqual(testMailCookie.verify,testMailCookie.reset);
 assert.equal(signup.value.includes(verification),false);
 assert.equal(openTestMail('verify',signup.value,key,now),verification);
 assert.equal(openTestMail('reset',reset.value,key,now),recovery);
 assert.equal(openTestMail('verify',reset.value,key,now),'');
 assert.equal(openTestMail('reset',signup.value,key,now),'');
 assert.equal(openTestMail('verify',signup.value,randomToken(),now),'');
 assert.equal(openTestMail('verify',signup.value,key,signup.expires.getTime()),'');
 assert.equal(openTestMail('verify',seal({mode:'supabase',access:`test-mail:verify:${verification}`,until:now+1000,accessUntil:now+1000},key),key,now),'');
 assert.throws(()=>sealTestMail('verify','not-a-token',key,now),/Invalid test mail payload/);
});
test('workspace routes select only their own section and keep destructive actions bounded',()=>{
 assert.equal(workspaceActive('/workspace','/workspace'),true);
 assert.equal(workspaceActive('/workspace/requests/new','/workspace/requests'),true);
 assert.equal(workspaceActive('/workspace/requests/new','/workspace'),false);
 assert.equal(workspaceActive('/workspace/requests-old','/workspace/requests'),false);
 assert.equal(workspaceActive('/workspace/profile','/workspace/profile'),true);
 assert.equal(requestFilter('injected'), '');assert.equal(requestFilter('fulfilled'),'fulfilled');
 assert.equal(pageIndex('2.4'),1);assert.equal(pageIndex('2'),2);
 assert.equal(canEditRequest('fulfilled'),false);assert.equal(canEditRequest('draft'),true);
 assert.equal(requestDisposition('withdrawn','private'),null);
 assert.equal(requestDisposition('draft','private'),'deleteRequest');
 assert.equal(requestDisposition('published','public'),'withdrawRequest');
 assert.equal(initials('Élodie 王','fr'),'É王');
});
test('business subsections keep organization context and use fixed mutation destinations',()=>{
 const orgs=[{id:'one'},{id:'two'}];
 assert.equal(selectOrganization(orgs,'').id,'one');assert.equal(selectOrganization(orgs,'TWO').id,'two');
 assert.equal(selectOrganization(orgs,'other-tenant'),undefined);
 assert.equal(businessSection('missed-sales/new'),'missed-sales/new');assert.equal(businessSection('//evil.example'),undefined);
 assert.equal(businessHref('requests','one',{org:'other',q:'two words'}),'/workspace/business/requests?q=two+words&org=one');
 assert.equal(businessMutationSection('sale-save'),'missed-sales/new');assert.equal(businessMutationSection('sale-save',true),'missed-sales');
 assert.equal(businessMutationSection('org-create',true),'overview');assert.equal(businessMutationSection('invite'),'members');
});

test('business role affordances and filter input remain explicit',()=>{
 assert.equal(managesSale('viewer','id','id'),false);assert.equal(managesSale('contributor','id','other'),false);
 assert.equal(managesSale('contributor','id','id'),true);assert.equal(managesSale('manager','id','other'),true);
 assert.deepEqual(invitationRoles('manager'),['contributor','viewer']);assert.ok(!invitationRoles('owner').includes('owner'));
 assert.deepEqual(memberRoles('manager','owner'),[]);assert.deepEqual(memberRoles('viewer','contributor'),[]);
 assert.equal(dateBound('2026-02-29'),'');assert.equal(dateBound('2028-02-29'),'2028-02-29');
 assert.equal(dateBound("2026-02-01'"),'');assert.equal(dateOrderValid('2026-12-17','2026-12-16'),false);
 assert.equal(validOption('other',['food','work']),'');
});
