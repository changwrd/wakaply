import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locales} from '../../src/i18n/locales.ts';
import {evidenceTopics} from '../../src/evidence/model.ts';
import {discoveryCopy,discoveryText} from '../../src/evidence/discovery-copy.ts';
import {topicMeta,defaultPublishedFilters,filterPublishedFindings,periodOptions,budgetBandLabel,coverageLabel,calculationLabel,periodLabel} from '../../src/evidence/discovery.ts';
const finding=(id,topic,country,windowStart,coverage='5-9',budget=null)=>({id,topic,country,windowStart,windowEnd:`${windowStart.slice(0,4)}-12-31`,coverage,reviewedOn:windowStart,source:'first_party',
 calculation:'exact-country-quarter-v1',limitation:'stated_requests_not_transactions',budget});
const rows=[
 finding('00000000-0000-4000-8000-000000000001','food-storage','NG','2024-10-01','5-9',{currency:'NGN',basis:'unit',bandLow:400,bandHigh:500}),
 finding('00000000-0000-4000-8000-000000000002','food-delivery','FR','2024-07-01','10-19'),
 finding('00000000-0000-4000-8000-000000000003','general-supplies','NG','2025-01-01','20+',{currency:'USD',basis:'total',bandLow:100,bandHigh:200})
];
test('published demand topic metadata covers every controlled evidence topic',()=>{
 for(const topic of evidenceTopics)assert.ok(topicMeta[topic]);
 assert.deepEqual(filterPublishedFindings(rows,defaultPublishedFilters,'en').map(row=>row.id),['00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002']);
 assert.deepEqual(periodOptions(rows),['2025-01-01','2024-10-01','2024-07-01']);
});
test('published demand filters use only approved projection and sort deterministically',()=>{
 assert.deepEqual(filterPublishedFindings(rows,{...defaultPublishedFilters,country:'NG'},'en').map(row=>row.id),['00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001']);
 assert.deepEqual(filterPublishedFindings(rows,{...defaultPublishedFilters,category:'food',kind:'service'},'en').map(row=>row.id),['00000000-0000-4000-8000-000000000002']);
 assert.deepEqual(filterPublishedFindings(rows,{...defaultPublishedFilters,period:'2024-10-01'},'en').map(row=>row.id),['00000000-0000-4000-8000-000000000001']);
 assert.deepEqual(filterPublishedFindings(rows,{...defaultPublishedFilters,sort:'oldest'},'en').map(row=>row.id),['00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003']);
 assert.equal(filterPublishedFindings(rows,{...defaultPublishedFilters,sort:'coverage'},'en')[0].id,'00000000-0000-4000-8000-000000000003');
 assert.equal(filterPublishedFindings(rows,{...defaultPublishedFilters,q:'delivery'},'fr').length,1);
 assert.equal(filterPublishedFindings(rows,{...defaultPublishedFilters,q:'not a match'},'en').length,0);
});
test('published demand display labels preserve decimal budgets, coverage bands and locale copy',()=>{
 assert.match(budgetBandLabel('en',rows[0]),/400.*500/);
 assert.equal(budgetBandLabel('en',rows[1]),null);
 assert.match(coverageLabel('en',rows[2]),/20/);
 assert.equal(calculationLabel('en',rows[0]),'Exact country-quarter aggregate');
 assert.ok(periodLabel('en',rows[0]).length>0);
 for(const locale of locales)for(const key of Object.keys(discoveryCopy))assert.ok(discoveryText(locale,key).trim());
});
