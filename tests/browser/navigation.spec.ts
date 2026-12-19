import {expect,test} from '@playwright/test';

test('example country options match SSR despite different browser region data',async({page,browser,baseURL})=>{
 const problems:string[]=[];
 page.on('pageerror',error=>problems.push(error.message));
 page.on('console',message=>{
  if(/hydrat|did not match|server.rendered|minified react error #(?:418|423|425)/i.test(message.text()))problems.push(message.text());
 });
 // Simulate the alternate English region name that sorts before Mexico, rather
 // than relying on the installed Chromium and Node having different ICU data.
 await page.addInitScript(()=>{
  const original=Intl.DisplayNames.prototype.of;
  Intl.DisplayNames.prototype.of=function(code){
   const {locale,type}=this.resolvedOptions();
   return type==='region'&&locale.startsWith('en')&&code==='KR'?'Korea':original.call(this,code);
  };
 });
 const options=async (tab:typeof page)=>tab.locator('.filters select').first().locator('option')
  .evaluateAll(elements=>elements.map(element=>[(element as HTMLOptionElement).value,element.textContent]));
 const mapOptions=(tab:typeof page)=>tab.locator('.geo-world .geo-hit')
  .evaluateAll(elements=>elements.map(element=>[element.getAttribute('data-country'),element.getAttribute('aria-label')]));
 const server=await browser.newContext({baseURL,javaScriptEnabled:false});
 try{
  const ssr=await server.newPage();
  for(const locale of ['en','zh','es','fr','ar','he','de','ko','ja']){
   const route=`/${locale}/discover`;
   await ssr.goto(route);
   const expected=await options(ssr);
   const expectedMap=await mapOptions(ssr);
   expect(expectedMap.find(([code])=>code==='KR')?.[1]).toContain(expected.find(([code])=>code==='KR')?.[1]??'missing locale label');
   expect(expected.find(([code])=>code==='KR')).toBeDefined();
   await page.goto(route);
   // A working filter proves the client has hydrated before we compare.
   const select=page.locator('.filters select').first();
   const filterAfterHydration=()=>expect(async()=>{
    await select.selectOption('KR');
    expect(await page.locator('.report-grid .report-card').count()).toBe(1);
   }).toPass({timeout:15000});
   await filterAfterHydration();
   expect(problems).toEqual([]);
   expect(await options(page)).toEqual(expected);
   expect(await mapOptions(page)).toEqual(expectedMap);
   if(locale==='en'){
    await page.reload();
    await filterAfterHydration();
    expect(await options(page)).toEqual(expected);
    expect(await mapOptions(page)).toEqual(expectedMap);
    await page.evaluate(()=>document.documentElement.dataset.hydrationProbe='same-document');
    await page.locator('.demand-switch a').filter({hasText:'Published demand'}).click();
    await expect(page).toHaveURL(/view=published/);
    await page.locator('.demand-switch a').filter({hasText:'Explore examples'}).click();
    await expect(select).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-hydration-probe','same-document');
    expect(await options(page)).toEqual(expected);
    expect(await mapOptions(page)).toEqual(expectedMap);
   }
  }
 }finally{await server.close();}
 expect(problems).toEqual([]);
});

test('world map highlights only fictional results, supports hover, keyboard selection and reset',async({page},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/en/discover');
 const map=page.locator('.geo-world'),geo=page.getByRole('region',{name:'Demand by country'});
 await expect(map).toBeVisible();
 expect(await map.locator('path').count()).toBeGreaterThan(170);
 const germany=map.getByRole('button',{name:/^Germany — Fictional reports: 1$/});
 await germany.locator('path').hover();
 await expect(geo.locator('.geo-readout')).toContainText('Germany');
 await expect(geo.locator('.geo-readout')).toContainText('Fictional reports: 1');
 await map.locator('path[data-country="LY"]').hover();
 await expect(geo.locator('.geo-readout')).toContainText('Libya');
 await expect(geo.locator('.geo-readout')).toContainText('No evidence shown in this view');
 await expect(async()=>{
  await germany.press('Space');
  await expect(page.locator('.filters select').first()).toHaveValue('DE',{timeout:750});
 }).toPass();
 await expect(germany).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('status')).toContainText('1');
 await page.screenshot({path:info.outputPath('world-map-desktop.png'),fullPage:true});
 await geo.getByRole('button',{name:'All',exact:true}).press('Enter');
 await expect(page.locator('.filters select').first()).toHaveValue('');
 await geo.locator('summary').press('Enter');
 await geo.locator('.geo-list').getByRole('button',{name:/Germany.*Fictional reports: 1/}).click();
 await expect(page.locator('.filters select').first()).toHaveValue('DE');
 await page.locator('#search').fill('no such report is available here');
 await expect(map).toHaveCount(0);
 await expect(geo).toContainText('No countries are available for these results.');
 await page.getByRole('link',{name:'Published demand',exact:true}).click();
 await expect(page.locator('.geo-world .geo-hit[data-country="DE"]')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'No published demand findings yet'})).toBeVisible();
 await expect(page.getByRole('link',{name:'Explore fictional examples',exact:true})).toBeVisible();
});

test.describe('touch layout',()=>{
 test.use({hasTouch:true});
 test('world map and country list fit tablet and mobile RTL',async({page},info)=>{
  for(const [locale,width,dir] of [['en',768,'ltr'],['ar',375,'rtl'],['he',320,'rtl']] as const){
   await page.setViewportSize({width,height:860});
   await page.goto(`/${locale}/discover`);
   const map=page.locator('.geo-world');
   await expect(map).toHaveCSS('direction','ltr');
   await expect(page.locator('html')).toHaveAttribute('dir',dir);
   await expect(async()=>{
    await map.locator('.geo-hit[data-country="DE"] path').tap();
    await expect(page.locator('.filters select').first()).toHaveValue('DE',{timeout:750});
   }).toPass();
   await page.locator('.geo-list summary').tap();
   await expect(page.locator('.geo-list button').first()).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   await page.screenshot({path:info.outputPath(`world-map-${locale}-${width}.png`),fullPage:true});
  }
 });
});

test('repeated route and locale transitions do not emit a React suspension error',async({page})=>{
 const problems:string[]=[];
 page.on('pageerror',error=>problems.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error'||(message.type()==='warning'&&/suspend|hydration/i.test(message.text())))problems.push(message.text());
 });
 await page.goto('/en');
 for(let round=0;round<3;round++){
  await page.getByRole('link',{name:'Discover',exact:true}).first().click();
  await expect(page).toHaveURL(/\/en\/discover$/);
  await page.getByRole('link',{name:'View report: Affordable shared cold storage'}).click();
  await expect(page).toHaveURL(/\/en\/discover\/shared-cold-storage$/);
  await page.getByRole('link',{name:'Explore demand',exact:true}).first().click();
  await expect(page).toHaveURL(/\/en\/discover$/);
  await page.getByRole('combobox',{name:'Language'}).selectOption('fr');
  await expect(page).toHaveURL(/\/fr\/discover$/);
  await expect(page.locator('html')).toHaveAttribute('lang','fr');
  await expect(page.getByRole('heading',{level:1})).toHaveText('Explorer la demande');
  await page.getByRole('combobox',{name:'Langue'}).selectOption('en');
  await expect(page).toHaveURL(/\/en\/discover$/);
  await page.getByRole('link',{name:'Wakaply',exact:true}).first().click();
  await expect(page).toHaveURL(/\/en$/);
 }
 expect(problems).toEqual([]);
});

test('switching locale keeps duplicate query parameters and the report section',async({page})=>{
 await page.goto('/en/discover/shared-cold-storage?ref=first&ref=second#evidence');
 await page.getByRole('combobox',{name:'Language'}).selectOption('fr');
 await expect(page).toHaveURL(/\/fr\/discover\/shared-cold-storage\?ref=first&ref=second#evidence$/);
 await expect(page.locator('#evidence h2')).toHaveText('Relier les indices');
});

test('hero evidence supports reduced motion, selection, and keyboard navigation',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/en');
 const map=page.locator('.hero .evidence-map');
 await expect(map.locator('.map-pulse').first()).toHaveCSS('animation-name','none');
 const signal=map.getByRole('button',{name:'My vegetables spoil before I sell them.'});
 await signal.focus();await signal.press('Enter');
 await expect(signal).toHaveAttribute('aria-pressed','true');
 await expect(map.locator('.map-track.active')).toHaveCount(2);
 await signal.press('Space');await expect(signal).toHaveAttribute('aria-pressed','false');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await expect(map.locator('.map-pulse').first()).toHaveCSS('animation-name','evidence-flow');
});

test('missed-sales fields wait for hydration before accepting input',async({page})=>{
 let release!:()=>void;
 const scriptsReady=new Promise<void>(resolve=>{release=resolve;});
 await page.route(/\/_next\/static\/.*\.js(?:\?|$)/,async route=>{
  await scriptsReady;
  await route.continue();
 });
 const requested=page.getByLabel('Requested product or service');
 try{
  await page.goto('/en/for-businesses',{waitUntil:'commit'});
  await expect(requested).toBeDisabled();
 }finally{release();}
 await expect(requested).toBeEnabled();
 await requested.fill('Reusable bottle');
 await expect(requested).toHaveValue('Reusable bottle');
});
