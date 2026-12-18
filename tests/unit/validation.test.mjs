import test from 'node:test';
import assert from 'node:assert/strict';
import {initialNeed,initialSale,issuesOf,needSchema,needBasics,saleSchema,storedSales} from '../../src/validation/entries.ts';
test('request validation rejects sparse input and defaults to private',()=>{
 const result=needBasics.safeParse(initialNeed);assert.equal(result.success,false);
 assert.deepEqual({...issuesOf(result.error)},{description:'short',country:'choose',city:'required'});
 const valid=needSchema.parse({...initialNeed,description:'An overnight freezer',country:'NG',city:' Lagos ',quantity:'٢',currency:'NGN'});
 assert.equal(valid.sharing,'private');assert.equal(valid.city,'Lagos');assert.equal(valid.budget,'');
});
test('missed sale validates amounts, required reason and stored records',()=>{
 const sale={...initialSale,requested:'Reusable packaging',city:'Montreal',reason:'Not stocked',quantity:'2',budget:'18,50',currency:'CAD'};
 assert.equal(saleSchema.safeParse(sale).success,true);
 assert.equal(saleSchema.safeParse({...sale,budget:'-8'}).success,false);
 assert.equal(saleSchema.safeParse({...sale,reason:'   '}).success,false);
 assert.equal(storedSales.safeParse([sale]).success,false);
 assert.equal(storedSales.safeParse([{...sale,id:'sale-1',createdAt:'2026-12-16T12:00:00Z'}]).success,true);
});