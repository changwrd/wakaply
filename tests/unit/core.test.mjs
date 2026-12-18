import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {demoReports} from '../../src/demo/fixtures.ts';
import {counterEvidence} from '../../src/demo/counter-evidence.ts';
import {messages} from '../../src/i18n/messages.ts';
import {textFor} from '../../src/phase2/copy.ts';
import {direction,locales,isLocale} from '../../src/i18n/locales.ts';
import {defaultFilters,searchReports,unitPrice} from '../../src/services/explore.ts';
import {localRepository,NEEDS_KEY,SALES_KEY} from '../../src/storage/local.ts';
const memory=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};};
const reports=demoReports('en');
const search=(filters)=>searchReports(reports,{...defaultFilters,...filters},r=>r.country);
test('keyword search normalizes accents and searches statements',()=>{
 assert.deepEqual(search({query:'Montreal'}).map(r=>r.id),['tool-drop']);
 assert.deepEqual(search({query:'ice morning'}).map(r=>r.id),['shared-cold-storage']);
 assert.deepEqual(search({query:'xyzzy'}),[]);
});
test('country, category, and type filters compose and keep inputs unchanged',()=>{
 assert.deepEqual(search({location:'CN',category:'food',type:'product'}).map(r=>r.id),['reusable-crates']);
 assert.deepEqual(search({location:'CN',type:'service'}),[]);
 assert.equal(search({sort:'signals'})[0].id,'shared-cold-storage');
 assert.equal(search({}).length,12);
 const reversed=[...reports].reverse();assert.equal(searchReports(reversed,defaultFilters,r=>r.country)[0].id,reports[0].id);assert.equal(reversed[0].id,reports.at(-1).id);
});
test('simulator does not forecast and handles localized decimals',()=>{
 assert.equal(unitPrice('١٥٠٠','bundle'),500);
 assert.ok(Math.abs(unitPrice('1200,30','bundle')-400.1)<1e-8);
 assert.equal(unitPrice('25','single'),25);
 for(const invalid of ['', 'Infinity','-25','5e3','10 000'])assert.equal(unitPrice(invalid,'single'),null);
});
test('local repositories persist and delete without touching other data',()=>{
 const store=memory();const needs=localRepository(store,NEEDS_KEY,v=>v);const sales=localRepository(store,SALES_KEY,v=>v);
 needs.add({id:'need',description:'A local request'});sales.add({id:'sale',requested:'Local-only'});
 assert.deepEqual(localRepository(store,SALES_KEY,v=>v).list(),[{id:'sale',requested:'Local-only'}]);
 assert.deepEqual(sales.remove('sale'),[]);assert.equal(needs.list().length,1);
});
test('corrupt persistence is surfaced instead of destroying user data',()=>{
 const store=memory();store.setItem(NEEDS_KEY,'not-json');const repo=localRepository(store,NEEDS_KEY,v=>v);
 assert.throws(()=>repo.add({id:'new'}));assert.equal(store.getItem(NEEDS_KEY),'not-json');
});
test('all locales include complete dictionaries and localized demos',()=>{
 const keys=Object.keys(messages('en')).sort();assert.equal(locales.length,9);
 for(const l of locales){
  const dict=messages(l);assert.deepEqual(Object.keys(dict).sort(),keys);
  assert.ok(Object.entries(dict).every(([key,text])=>text.trim()&&key!==text),l);
  assert.ok(dict.headline!==messages('en').headline||l==='en');
  assert.deepEqual(demoReports(l).map(r=>r.id),reports.map(r=>r.id));
  assert.ok(demoReports(l).every(r=>r.title&&r.evidence.every(e=>e.text&&e.original)));
  assert.ok(counterEvidence('shared-cold-storage',l));
 }
 const root=new URL('../../src/',import.meta.url);
 for(const file of readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.tsx'))){
  const src=readFileSync(new URL(file.replaceAll('\\','/'),root),'utf8');
  for(const [,key] of src.matchAll(/(?:\bt\(|\slabel=)["']([a-z]\w*)["']/g))assert.ok(keys.includes(key)||typeof textFor('en')(key)==='string',`${file}: ${key}`);
 }
});
test('only Arabic and Hebrew are right to left',()=>{
 assert.deepEqual(locales.filter(l=>direction(l)==='rtl'),['ar','he']);assert.equal(isLocale('xx'),false);
});
test('demo data stays fictional and isolated from device entries',()=>{
 const store=memory();localRepository(store,NEEDS_KEY,v=>v).add({id:reports[0].id,title:'Not a demo'});
 assert.ok(reports.every(r=>r.kind==='fictional'&&r.evidence.length>=2));
 assert.equal(new Set(reports.map(r=>r.country)).size,12);
 assert.equal(demoReports('en')[0].title,'Affordable shared cold storage');
 const german=demoReports('en').find(r=>r.id==='cargo-bike-repair').evidence[0];
 assert.equal(german.originalLocale,'de');assert.notEqual(german.original,german.text);
});