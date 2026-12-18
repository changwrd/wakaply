import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatDecimal,summarizeEvidence} from '../../src/insights/summary.ts';
import {dashboardText} from '../../src/insights/copy.ts';
import {locales} from '../../src/i18n/locales.ts';
const row=(id,props={})=>({id,quantity:'1',budget:'250',currency:'USD',budgetUnit:'total',date:'2026-12-17',country:'US',location:'Fixture area',...props});

test('confirmed inputs preserve exact recorded quantity and totals and derive valid rates per record',()=>{
 const a=row('a'),b=row('b',{quantity:'2',budget:'480',date:'2026-12-18'});
 const data=summarizeEvidence([a,b,a]);
 assert.equal(data.count,2);assert.deepEqual(data.quantities,[{unit:null,count:2,amount:'3'}]);
 assert.deepEqual(data.budgets,[{currency:'USD',count:2,amount:'730'}]);
 assert.deepEqual(data.rates,[{currency:'USD',unit:null,derived:2,count:2,low:'240',high:'250',rounded:false}]);
 assert.equal(data.earliest,a.date);assert.equal(data.latest,b.date);
});

test('currency, quantity units and budget bases stay separate without converting missing quantities',()=>{
 const data=summarizeEvidence([row('a',{quantity:'5',quantityUnit:'kg',budget:'217.01'}),row('b',{quantity:'2',quantityUnit:'piece',budget:'2.0001',currency:'EUR'}),
  row('c',{quantity:null,budget:'90',budgetUnit:'hour'}),row('d',{quantity:'3',budget:'12',budgetUnit:'unit'})]);
 assert.equal(data.skippedBases,1);assert.deepEqual(data.quantities.map(q=>q.amount),['5','2','3']);
 assert.deepEqual(data.budgets.map(q=>q.amount),['217.01','2.0001']);assert.deepEqual(data.rates.map(q=>q.low),['43.402','1.0001','12']);
 assert.equal(summarizeEvidence([row('a',{quantity:'0'}),row('b',{quantity:null})]).rates.length,0);
 assert.equal(summarizeEvidence([row('a',{quantity:'2',quantityUnit:'piece'}),row('b',{quantity:'3'})]).rates.length,1);
});

test('decimal arithmetic remains exact above Number safe precision and marks rational rounding',()=>{
 const rows=Array.from({length:150},(_,n)=>row(`r${n}`,{budget:'99999999999.9999',quantity:'3'}));
 assert.equal(summarizeEvidence(rows).budgets[0].amount,'14999999999999.985');
 assert.equal(formatDecimal('en','14999999999999.985','USD'),'USD\u00a014,999,999,999,999.985');
 const rate=summarizeEvidence([row('a',{budget:'1',quantity:'3'})]).rates[0];assert.equal(rate.low,'0.3333');assert.equal(rate.rounded,true);
 assert.equal(formatDecimal('de','730.0001','USD'),'730,0001\u00a0USD');
});

test('dashboard review, consent and disclosure language is populated for all nine locales',()=>{
 for(const locale of locales)for(const key of ['findings','awaiting','unitsMissing','caution','alternatives','confirmAs','revoked','initiator','overlap'])
  assert.ok(dashboardText(locale,key).trim());
});
