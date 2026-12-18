import test from 'node:test';
import assert from 'node:assert/strict';
import {rotateOnce,shouldRefresh} from '../../src/phase2/session-renewal.ts';
import {workspaceDestination} from '../../src/phase2/workspace-return.ts';
import {formatDecimal} from '../../src/insights/summary.ts';
import {presentationText} from '../../src/insights/copy.ts';
import {locales} from '../../src/i18n/locales.ts';

const token=(accessUntil,extra={})=>({mode:'supabase',access:'old',refresh:'fixture-parent',accessUntil,until:Date.now()+600000,...extra});

test('refresh eligibility is windowed and cannot extend an expired or recovery session',()=>{
 const now=Date.now();assert.equal(shouldRefresh(token(now+29_000),now),true);
 assert.equal(shouldRefresh(token(now-1),now),true);assert.equal(shouldRefresh(token(now+31_000),now),false);
 for(const state of [token(now,{mode:'test'}),token(now,{until:now}),token(now,{recovery:true}),token(now,{refresh:undefined})])
  assert.equal(shouldRefresh(state,now),false);
});

test('coalesces parallel exchanges, uses rotated credentials and preserves absolute expiry',async()=>{
 const parent=token(Date.now()-1000),calls=[];
 const exchange=async input=>{calls.push(input);await Promise.resolve();return token(Date.now()+70000,{access:'rotated',refresh:'fixture-child',until:parent.until+900000});};
 const [a,b]=await Promise.all([rotateOnce(parent,exchange),rotateOnce({...parent,until:parent.until-100},exchange)]);
 assert.deepEqual(calls,['fixture-parent']);assert.equal(a.refresh,'fixture-child');assert.equal(a.until,parent.until);assert.equal(b.until,parent.until-100);
 await rotateOnce(a,exchange);assert.deepEqual(calls,['fixture-parent','fixture-child']);
});

test('invalid refresh failures are propagated and never reused',async()=>{
 const stale=token(Date.now()-1000);let calls=0;
 const fail=async()=>{calls++;throw new Error('mock unavailable');};
 await assert.rejects(rotateOnce(stale,fail));await assert.rejects(rotateOnce(stale,fail));assert.equal(calls,2);
 await assert.rejects(rotateOnce({...stale,until:0},async()=>assert.fail('expired absolute session')));
});

test('reauthentication destinations are fixed workspace paths with safe localized context',()=>{
 const org='abcdefab-abcd-abcd-abcd-abcdefabcdef';
 assert.equal(workspaceDestination(`/ar/workspace/business/insights?org=${org}&view=history&token=secret`,'ar'),`/ar/workspace/business/insights?org=${org}&view=history`);
 assert.equal(workspaceDestination('/workspace/profile','he'),'/he/workspace/profile');
 for(const address of ['//evil.invalid','https://evil.invalid','/\\evil.invalid','/es/workspace','/en/workspace/../api','/en/workspace%2F','/en/account/signin','/en/workspace#test'])
  assert.equal(workspaceDestination(address,'en'),undefined,address);
});

test('decimal presentation trims database padding without dropping significant quantities or currency minor units',()=>{
 assert.equal(formatDecimal('en','1.0000'),'1');assert.equal(formatDecimal('de','2.1250'),'2,125');
 assert.equal(formatDecimal('en','250.0000','USD'),'USD\u00a0250.00');assert.equal(formatDecimal('en','250.0000','JPY'),'JPY\u00a0250');
 assert.equal(formatDecimal('en','250.1250','KWD'),'KWD\u00a0250.125');assert.equal(formatDecimal('en','0.0010','USD'),'USD\u00a00.001');
 for(const locale of locales)for(const key of ['recordA','recordB','unitUnknown','noQueue','confirmedEffect','reviewedEffect','reviewerUnknown','more'])
  assert.ok(presentationText(locale,key));
});
