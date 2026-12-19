import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locales} from '../../src/i18n/locales.ts';
import {countryTiles,scenarioPrice,exampleBudgetSeries} from '../../src/domain/report-intelligence.ts';
import {evidenceTopics} from '../../src/evidence/model.ts';
import {discoveryCopy,discoveryText} from '../../src/evidence/discovery-copy.ts';
import {geographyLabels} from '../../src/evidence/report-labels.ts';
import world from '../../src/evidence/world-miller.json' with {type:'json'};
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
 assert.deepEqual(filterPublishedFindings(rows,{...defaultPublishedFilters,sort:'coverage'},'en').map(row=>row.coverage),['20+','10-19','5-9']);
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
test('country counts use only the supplied view and preserve localized labels and order',()=>{
 assert.deepEqual(countryTiles([{country:'NG'},{country:'NG'},{country:'KR'}],[{code:'KR',label:'Korea'},{code:'NG',label:'Nigeria'},{code:'MX',label:'Mexico'}]),[
  {code:'KR',label:'Korea',count:1},{code:'NG',label:'Nigeria',count:2}]);
 assert.deepEqual(countryTiles([],[{code:'NG',label:'Nigeria'}]),[]);
});
test('bundled boundaries and server-generated map labels cover the nine discovery languages',()=>{
 assert.ok(Object.keys(world).length>170);
 for(const code of ['NG','DE','MX','KR','FR','AU','US','JP'])assert.match(world[code],/^M[\d.-]+,[\d.-]+.*Z$/);
 for(const locale of locales){
  const examples=geographyLabels(locale,'examples'),published=geographyLabels(locale,'published');
  assert.ok(examples.countries.KR.trim());
  assert.notEqual(examples.countries.KR,'KR');
  for(const key of ['title','description','empty','list','shown','notShown','count'])assert.ok(examples[key].trim());
  assert.notEqual(examples.count,published.count);
  assert.deepEqual(examples.countries,published.countries);
 }
});
test('scenario arithmetic preserves localized input and rounds exactly once at minor-unit precision',()=>{
 assert.deepEqual(scenarioPrice('١٠٫٠١',3,2),{decimal:'3.34',rounded:true});
 assert.deepEqual(scenarioPrice('10.005',1,2),{decimal:'10.01',rounded:true});
 assert.deepEqual(scenarioPrice('1500',3,0),{decimal:'500',rounded:false});
 assert.deepEqual(scenarioPrice('0.003',3,3),{decimal:'0.001',rounded:false});
 assert.equal(scenarioPrice('0',3,2),null);
 assert.equal(scenarioPrice('1,234.00',1,2),null);
});
test('example budget observations remain separate by currency and missing is not zero',()=>{
 assert.deepEqual(exampleBudgetSeries([{budget:{currency:'USD',amount:120}},{},{budget:{currency:'JPY',amount:130}},{budget:{currency:'USD',amount:100}}]),{
  missing:1,series:[{currency:'USD',amounts:[100,120]},{currency:'JPY',amounts:[130]}]});
});
