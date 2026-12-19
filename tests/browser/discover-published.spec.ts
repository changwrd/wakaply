import {expect,test,type Page} from '@playwright/test';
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
test('withdrawing a contributor removes the finding from discovery',async({page})=>{
 test.skip(!fixture,'Run the disposable discovery harness.');
 await signIn(page,fixture!.contributor);
 await page.goto(`/en/workspace/requests/new?edit=${fixture!.source}`);
 await page.getByRole('button',{name:'Withdraw aggregation permission'}).click();
 await expect(page.getByRole('status').filter({hasText:'Changes saved'})).toBeVisible();
 await page.context().clearCookies();
 await page.goto('/en/discover?view=published');
 await expect(page.getByRole('heading',{name:'No published demand findings yet',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Explore fictional examples',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Food storage equipment',exact:true})).toHaveCount(0);
});
