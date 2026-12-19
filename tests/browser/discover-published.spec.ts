import {expect,test,type Page} from '@playwright/test';
const errorsByPage=new WeakMap<Page,string[]>();
test.beforeEach(({page})=>{
 const errors:string[]=[];
 errorsByPage.set(page,errors);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',msg=>{if(msg.type()==='error'&&!/^Failed to load resource:.*\b404\b/.test(msg.text()))errors.push(msg.text());});
});
test.afterEach(({page})=>expect(errorsByPage.get(page)).toEqual([]));
const fixture=process.env.PLAYWRIGHT_DISCOVERY==='on'&&process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE
 ?JSON.parse(process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE) as {admin:string;contributor:string;source:string;topic:string;country:string;period:string}:null;
async function signIn(page:Page,email:string){
 await page.context().clearCookies();await page.goto('/en/account/signin');
 await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/en\/workspace(?:\?|$)/);
}
test('published demand and fictional examples stay separate with shareable filters and reports',async({page},info)=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 await page.goto('/en/discover');
 await expect(page.getByRole('link',{name:'View report: Affordable shared cold storage'})).toBeVisible();
 await expect(page.getByRole('status')).toContainText('12');
 await expect(page.getByRole('heading',{name:'Food storage equipment',exact:true})).toHaveCount(0);
 await page.getByRole('link',{name:'Published demand',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/discover\?view=published$/);
 await expect(page.getByRole('heading',{name:'Published demand',exact:true})).toBeVisible();
 await expect(page.getByRole('status')).toContainText('1');
 const card=page.locator('.demand-card');
 await expect(card).toContainText('Food storage equipment');await expect(card).toContainText('Nigeria');
 await expect(card).toContainText(/5–9/);await expect(card).toContainText(/NGN\s*400\.00.*NGN\s*500\.00/);
 await expect(card).toContainText('Confirmed cluster aggregate');
 await expect(page.getByText('These are recorded requests, not sales, revenue or guaranteed purchases.')).toBeVisible();
 await expect(page.getByText('Fictional demonstration',{exact:true})).toHaveCount(0);
 await page.goBack();await expect(page).toHaveURL(/\/en\/discover$/);
 await expect(page.getByRole('link',{name:'View report: Affordable shared cold storage'})).toBeVisible();
 await page.goto('/en/discover?view=published&q=not-a-match');
 await expect(page.getByRole('heading',{name:'No published findings match these filters',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Clear filters',exact:true}).first().click();
 await expect(page.getByRole('status')).toContainText('1');
 await page.goto('/en/discover?view=published&country=NG&category=food&kind=product&period=2024-10-01&sort=coverage');
 await expect(page.getByRole('link',{name:/Country: Nigeria/})).toBeVisible();
 await expect(page.getByRole('link',{name:/Category: Food/})).toBeVisible();
 await expect(page.getByRole('status')).toContainText('1');
 await page.screenshot({path:info.outputPath('published-demand-filters.png'),fullPage:true});
 await page.locator('.demand-card').getByRole('link',{name:'View finding'}).click();
 await expect(page).toHaveURL(/\/en\/discover\/published\/[0-9a-f-]{36}$/);
 await expect(page.getByRole('heading',{name:'Food storage equipment',exact:true})).toBeVisible();
 await expect(page.getByText('First-party requests',{exact:true})).toBeVisible();
 await expect(page.getByText('These are recorded requests, not sales, revenue or guaranteed purchases.')).toBeVisible();
 await page.getByRole('link',{name:'Back to published demand',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/discover\?view=published$/);
});
test('keyboard geography filters stay source-specific; reports explain budgets and scenarios',async({page},info)=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 await page.goto('/en/discover?view=published');
 const geo=page.getByRole('region',{name:'Demand by country'});
 const nigeria=geo.getByRole('link',{name:/^Nigeria — Published findings: 1$/});
 await expect(nigeria).toBeVisible();
 await expect(geo.locator('.geo-hit')).toHaveCount(1);
 await nigeria.focus();
 await expect(geo.locator('.geo-readout')).toContainText('Published findings: 1');
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/country=NG/);
 await expect(page.locator('.demand-filters select[name="country"]')).toHaveValue('NG');
 await expect(nigeria).toHaveAttribute('aria-current','true');
 await page.screenshot({path:info.outputPath('published-geography.png'),fullPage:true});
 await page.getByRole('link',{name:'View finding'}).click();
 await expect(page.locator('.budget-band')).toContainText('NGN');
 await expect(page.locator('.budget-band')).toContainText('Per unit');
 await expect(page.locator('.budget-band')).toContainText('It is not a distribution.');
 await expect(page.getByText('Fictional cabinet with standardized requirements',{exact:false})).toHaveCount(0);
 await expect(page.getByText('Fixture district',{exact:false})).toHaveCount(0);
 await expect(page.locator('main')).not.toContainText(fixture!.source);
 await expect(page.getByRole('heading',{name:'How to interpret this'})).toBeVisible();
 await page.screenshot({path:info.outputPath('published-report.png'),fullPage:true});

 await page.goto('/en/discover');
 const germany=geo.getByRole('button',{name:/^Germany — Fictional reports:/});
 await germany.focus();
 await page.keyboard.press('Space');
 await expect(page.locator('.filters select').first()).toHaveValue('DE');
 await expect(germany).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('status')).toContainText('1');
 await geo.getByRole('button',{name:'All',exact:true}).click();
 await page.getByRole('link',{name:'View report: Affordable shared cold storage'}).click();
 await page.getByLabel(/Proposed total price/).fill('1000');
 await page.getByLabel('Offering').selectOption('bundle');
 await expect(page.locator('output')).toContainText('333.33');
 await expect(page.getByText('Rounded to the currency’s minor unit.')).toBeVisible();
 await expect(page.getByText('Without a stated budget:',{exact:false})).toBeVisible();
 await expect(page.getByText('Fictional demonstration',{exact:false}).first()).toBeVisible();
 await page.screenshot({path:info.outputPath('fictional-report.png'),fullPage:true});
 for(const [locale,width] of [['en',768],['ar',375],['he',320]] as const){
  await page.setViewportSize({width,height:840});
  await page.goto(`/${locale}/discover/shared-cold-storage`);
  await expect(page.locator('#report-budget')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath(`fictional-report-${locale}-${width}.png`),fullPage:true});
 }
});
test('published demand fits Arabic and Hebrew RTL mobile layouts',async({page},info)=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 await page.setViewportSize({width:320,height:800});
 for(const [locale,heading] of [['ar','الطلب المنشور'],['he','ביקוש שפורסם']] as const){
  await page.goto(`/${locale}/discover?view=published`);
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({path:info.outputPath(`published-demand-${locale}-320.png`),fullPage:true});
 }
});
test('signing in to save a report returns to that report, and saved reports reopen and remove',async({page})=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 const path='/en/discover/shared-cold-storage';
 await page.goto(path);
 await page.getByRole('link',{name:/Sign in.*Save report/}).click();
 await expect(page).toHaveURL(url=>url.pathname==='/en/account/signin'&&url.searchParams.get('returnTo')===path);
 await page.getByLabel('Email address').fill(fixture!.contributor);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(url=>url.pathname===path);
 await page.getByRole('button',{name:'Save report',exact:true}).click();
 await page.goto('/en/workspace/saved');
 const saved=page.getByRole('article').filter({hasText:'Affordable shared cold storage'});
 await saved.getByRole('link',{name:'View report'}).click();
 await expect(page).toHaveURL(url=>url.pathname===path);
 await page.goBack();
 await saved.getByRole('button',{name:'Remove saved report'}).click();
 await expect(page.getByText('Nothing saved yet')).toBeVisible();
});
test('withdrawing a contributor removes the finding from discovery',async({page,browser,baseURL})=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 await page.goto('/en/discover?view=published');
 const view=page.getByRole('link',{name:'View finding'});
 const report=await view.getAttribute('href');
 expect(report).toBeTruthy();
 const before=await page.request.get('/api/evidence/findings');
 expect(before.headers()['cache-control']).toContain('no-store');
 expect(await before.json()).toEqual({findings:[expect.objectContaining({country:'NG',coverage:'5-9'})]});
 expect(await before.text()).not.toContain(fixture!.source);
 expect(await before.text()).not.toContain('Fixture district');
 await view.click();
 await expect(page.locator('.demand-report')).toBeVisible();
 const context=await browser.newContext({baseURL});
 try{
  const contributor=await context.newPage();
  await signIn(contributor,fixture!.contributor);
  await contributor.goto(`/en/workspace/requests/new?edit=${fixture!.source}`);
  await contributor.getByRole('button',{name:'Withdraw aggregation permission'}).click();
  await expect(contributor.getByRole('status').filter({hasText:'Changes saved'})).toBeVisible();
 }finally{await context.close();}
 await page.goBack();
 await expect(page.getByRole('heading',{name:'No published demand findings yet',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Explore fictional examples',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Food storage equipment',exact:true})).toHaveCount(0);
 await expect(page.locator('.geo-world')).toHaveCount(0);
 expect(await (await page.request.get('/api/evidence/findings')).json()).toEqual({findings:[]});
 await page.goForward();
 await expect(page).toHaveURL(url=>url.pathname===report);
 await expect(page.locator('.demand-report')).toHaveCount(0);
 await page.goto(report!);
 await expect(page.locator('.demand-report')).toHaveCount(0);
});
