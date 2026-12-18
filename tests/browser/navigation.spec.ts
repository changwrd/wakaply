import {expect,test} from '@playwright/test';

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