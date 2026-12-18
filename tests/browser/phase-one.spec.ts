import {test,expect} from '@playwright/test';

test('discover combines filters, handles empty state and navigates to report',async({page})=>{
 await page.goto('/en/discover');await expect(page.getByRole('status')).toContainText('12');
 await page.getByLabel('Location').selectOption('DE');await page.getByLabel('Category').selectOption('mobility');await page.getByLabel('Type').selectOption('service');
 await expect(page.getByRole('status')).toContainText('1');
 await page.getByRole('searchbox').fill('not a match');await expect(page.getByText('No matching opportunities')).toBeVisible();
 await page.getByRole('button',{name:'Clear filters'}).first().click();
 await page.getByRole('link',{name:'View report: Affordable shared cold storage'}).click();
 await expect(page).toHaveURL(/shared-cold-storage/);
 await page.getByRole('link',{name:/Connect Evidence/}).click();await expect(page).toHaveURL(/#evidence$/);
 const quote=page.getByRole('button',{name:'My vegetables spoil before I sell them.'});await quote.click();await expect(quote).toHaveAttribute('aria-pressed','true');
 await page.getByText('Show original statement').first().click();await expect(page.locator('details[open] [lang="en"]')).toHaveText('My vegetables spoil before I sell them.');
 await page.getByText('Challenge this opportunity').click();await expect(page.getByText(/neighbor’s freezer/)).toBeVisible();
 await page.getByRole('link',{name:/What If/}).click();await page.getByLabel(/Proposed total price/).fill('1500');await page.getByLabel('Offering').selectOption('bundle');
 await expect(page.locator('output')).toContainText(/500/);
});

test('request validation, locale changes, RTL, preview, and device-only persistence',async({page})=>{
 await page.goto('/en/express-a-need');await page.getByRole('button',{name:'Continue'}).click();await expect(page.getByText('Enter at least 10 characters.')).toBeVisible();
 const request='I need a lockable bicycle shelter.';
 await page.getByLabel('Describe what you need').fill(request);
 await page.getByRole('combobox',{name:'Language'}).selectOption('ar');await expect(page).toHaveURL(/\/ar\/express-a-need/);await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.locator('textarea')).toHaveValue(request);
 await page.getByRole('combobox',{name:'اللغة'}).selectOption('he');await expect(page).toHaveURL(/\/he\/express-a-need/);await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await page.getByRole('combobox',{name:'שפה'}).selectOption('en');await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await page.getByLabel('Country').selectOption('GB');await page.getByLabel('City or approximate location').fill('London');await page.getByRole('button',{name:'Continue'}).click();
 await expect(page.getByLabel('Sharing preference')).toHaveValue('private');await page.getByRole('button',{name:'Continue'}).click();
 await expect(page.getByRole('heading',{name:'Review your entry'})).toBeVisible();await expect(page.getByText(request)).toBeVisible();
 await page.getByRole('button',{name:'Edit: Your need'}).click();await expect(page.getByLabel('Describe what you need')).toHaveValue(request);
 await page.getByRole('button',{name:'Continue'}).click();await page.getByRole('button',{name:'Continue'}).click();await page.getByRole('button',{name:'Save on this device'}).click();
 await expect(page.getByRole('heading',{name:'Saved on this device'})).toBeVisible();await page.reload();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('wakaply.needs.v1')??'[]'))).toEqual([expect.objectContaining({description:request,sharing:'private'})]);
 await page.goto('/en/discover');await expect(page.getByText(request)).toHaveCount(0);
 await page.goto('/en/express-a-need');await page.getByText('Requests on this device').click();
 await page.getByRole('button',{name:"Delete: "+request}).click();await expect(page.getByText('No entries recorded yet.')).toBeVisible();
});

test('missed sales persist across reload and can be deleted',async({page})=>{
 await page.goto('/en/for-businesses');await page.getByLabel('Requested product or service').fill('Reusable bottle');await page.getByLabel('Reason unavailable').fill('Supplier out of stock');await page.getByLabel('City or approximate location').fill('Nairobi');
 await page.getByRole('button',{name:'Save on this device'}).click();await expect(page.getByRole('heading',{name:'Reusable bottle'})).toBeVisible();
 await page.reload();await expect(page.getByRole('heading',{name:'Reusable bottle'})).toBeVisible();
 await page.getByRole('button',{name:'Delete: Reusable bottle'}).click();await expect(page.getByText('No entries recorded yet.')).toBeVisible();await page.reload();await expect(page.getByText('No entries recorded yet.')).toBeVisible();
});

test('language selection persists when returning to the unprefixed route',async({page})=>{
 await page.goto('/en');await page.getByRole('combobox',{name:'Language'}).selectOption('ja');await expect(page).toHaveURL(/\/ja$/);
 await page.goto('/');await expect(page).toHaveURL(/\/ja$/);await expect(page.locator('html')).toHaveAttribute('lang','ja');
});

for(const width of [1440,768,375,320]){
 test(`responsive inspection and screenshot at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:900});
  for(const [name,path] of [['home','/en'],['discover','/en/discover'],['report','/en/discover/shared-cold-storage'],['express','/en/express-a-need'],['business','/en/for-businesses'],['how','/en/how-it-works'],['rtl','/ar']]){
   await page.goto(path);await expect(page.locator('h1')).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth),`${name} extends beyond its viewport`).toBeLessThanOrEqual(width);
   await page.screenshot({path:info.outputPath(`${name}-${width}.png`),fullPage:true,animations:'disabled'});
  }
 });
}