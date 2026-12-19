import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locales} from '../../src/i18n/locales.ts';
import {copy,evidenceText} from '../../src/evidence/copy.ts';
import {evidenceTopics,evidenceStates,evidenceReasons,eligibilityCodes} from '../../src/evidence/model.ts';
import {evidenceFindingsResponse} from '../../src/evidence/http.ts';
import {publicationCopy,publicationText} from '../../src/evidence/publication-copy.ts';

test('public evidence interface copy is populated for all nine languages',()=>{
 for(const locale of locales){
  for(const value of Object.values(copy))assert.ok(value[locales.indexOf(locale)].trim());
  for(const topic of evidenceTopics)assert.ok(evidenceText(locale,topic).trim());
  for(const state of evidenceStates.filter(value=>!['pending','approved','rejected','withdrawn'].includes(value)))assert.ok(evidenceText(locale,state).trim());
  for(const reason of evidenceReasons.filter(value=>value!=='duplicate'))assert.ok(evidenceText(locale,reason).trim());
  for(const eligibility of eligibilityCodes.filter(value=>value!=='withdrawn'))assert.ok(evidenceText(locale,eligibility).trim());
 }
 assert.equal(evidenceText('ar','notice'),copy.notice[4]);
 assert.equal(evidenceText('he','notice'),copy.notice[5]);
});

test('the public evidence API accepts no probe inputs and never queries when disabled',async()=>{
 let calls=0;
 const response=await evidenceFindingsResponse(async()=>{calls++;return [];},()=>false);
 assert.equal(calls,0);assert.equal(response.status,200);
 assert.deepEqual(Object.fromEntries(response.headers),{
  'cache-control':'private, no-store, max-age=0',
  'content-type':'application/json',
  'x-content-type-options':'nosniff',
  'x-robots-tag':'noindex'
 });
 assert.deepEqual(await response.json(),{findings:[]});
});

test('published evidence is projected without raw source records and provider failures stay silent',async()=>{
 const finding={id:'9e6c1ba3-bf4e-4f15-9c21-904611c136a4',topic:'food-storage',country:'NG',windowStart:'2024-10-01',windowEnd:'2025-01-01',
  coverage:'5-9',reviewedOn:'2025-01-02',source:'first_party',calculation:'exact-country-quarter-v1',limitation:'stated_requests_not_transactions',
  budget:{currency:'NGN',basis:'total',bandLow:400,bandHigh:500}};
 const enabled=await evidenceFindingsResponse(async()=>[finding],()=>true);
 assert.deepEqual(await enabled.json(),{findings:[finding]});
 const malformed=await evidenceFindingsResponse(async()=>[{...finding,sourceId:'must-not-leak'},finding],()=>true);
 assert.deepEqual((await malformed.json()).findings,[finding]);
 const failed=await evidenceFindingsResponse(async()=>{throw Error('internal projection failure');},()=>true);
 assert.deepEqual(await failed.json(),{findings:[]});
});
test('cluster publication readiness copy is complete in all nine languages',()=>{
 for(const locale of locales)for(const key of Object.keys(publicationCopy))
  assert.ok(publicationText(locale,key).trim());
});
