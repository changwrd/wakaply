import {test,expect,type Page} from '@playwright/test';

const base='/workspace/business';
const subsections=['','/missed-sales','/missed-sales/new','/requests','/recurring','/members','/settings'];
const orgPath=(part:string,id:string)=>`/en${base}${part}?org=${id}`;

async function account(page:Page,tag:string){
 const address=`business-${tag}-${Date.now()}@example.invalid`;
 await page.goto('/en/account/signup');
 await expect(page.getByText('Local test authentication. No real email is sent.')).toBeVisible();
 await page.getByLabel('Email address').fill(address);await page.getByLabel('Password',{exact:true}).fill('Business workspace test!');
 await page.getByRole('button',{name:'Create an account'}).click();await page.getByRole('link',{name:'Open local test link'}).click();
 await page.getByRole('button',{name:'Verify email'}).click();await expect(page).toHaveURL(/\/workspace$/);
 return address;
}
async function createOrg(page:Page,name:string){
 await page.goto(`/en${base}/settings`);
 const form=page.locator('form[action="/api/wakaply/org-create"]');
 await form.getByLabel('Organization name').fill(name);await form.getByRole('button',{name:'Create organization'}).click();
 await expect(page.getByRole('heading',{level:1,name})).toBeVisible();
 const id=new URL(page.url()).searchParams.get('org');expect(id).toMatch(/^[a-f0-9-]{36}$/);
 return id!;
}
async function record(page:Page,id:string,description:string,qty:string,budget:string,currency:string,unit:string){
 await page.goto(orgPath('/missed-sales/new',id));
 const form=page.locator('form[action="/api/wakaply/sale-save"]');
 await form.getByLabel('Requested product or service').fill(description);
 await form.getByLabel('Reason unavailable').fill('Out of stock');
 await form.getByLabel('Country').selectOption('NG');await form.getByLabel('City or approximate location').fill('Lagos');
 await form.getByLabel('Category').selectOption('food');await form.getByLabel('Urgency').selectOption('soon');
 await form.getByLabel('Quantity').fill(qty);await form.getByLabel('Stated budget').fill(budget);
 await form.getByLabel('Currency').selectOption(currency);await form.getByLabel('Budget unit').selectOption(unit);
 await form.getByLabel('Request date').fill('2026-12-10');
 await expect(form.getByLabel('Permission for anonymized analysis')).not.toBeChecked();
 await form.getByRole('button',{name:'Record missed sale'}).click();
 await expect(page).toHaveURL(/\/business\/missed-sales\?/);
 await expect(page.getByRole('status')).toContainText('Changes saved');
}

test('business subsections do not expose organization content when signed out',async({page,request,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 const signin=await request.get('/en/account/signin');const configured=!(await signin.text()).includes('Accounts and persistent workspaces are not configured');
 for(const section of subsections){
  const path=`/fr${base}${section}`,response=await request.get(path,{maxRedirects:0});
  if(configured&&response.status()===307){expect(new URL(response.headers().location,origin).pathname).toBe('/fr/account/signin');}
  else{
   expect(response.ok()).toBe(true);const html=await response.text();
   expect(html).not.toContain('action="/api/wakaply/sale-save"');expect(html).not.toContain('action="/api/wakaply/invite"');
   if(configured){await page.goto(path,{waitUntil:'domcontentloaded'});await expect(page).toHaveURL(url=>url.pathname==='/fr/account/signin');}
  }
 }
});

test('business navigation, organization switching and viewer permissions',async({page,browser},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires isolated local test authentication, never live authentication.');
 await page.setViewportSize({width:1440,height:940});
 await account(page,'owner');
 await page.goto(`/en${base}`);await expect(page.getByRole('heading',{name:'Start with one unmet request'})).toBeVisible();
 const first=await createOrg(page,'Workspace Fixture North');
 const second=await createOrg(page,'Workspace Fixture South');
 const nav=page.getByRole('navigation',{name:'Business workspace navigation'});
 await nav.getByRole('link',{name:'Members'}).click();
 await expect(nav.getByRole('link',{name:'Members'})).toHaveAttribute('aria-current','page');
 const switcher=page.getByRole('combobox',{name:'Organization',exact:true});await switcher.selectOption(first);
 await page.getByRole('button',{name:'Switch organization'}).click();
 await expect(page).toHaveURL(new RegExp(`/business/members\\?org=${first}$`));
 await expect(page.getByRole('heading',{level:1,name:'Workspace Fixture North'})).toBeVisible();
 await expect(page.getByText('Add another owner before changing or removing this owner.')).toBeVisible();
 await page.screenshot({path:info.outputPath('business-members-desktop.png'),fullPage:true,caret:'initial'});
 const context=await browser.newContext({baseURL:'http://localhost:3001',viewport:{width:375,height:850}});
 try{
  const viewer=await context.newPage();const address=await account(viewer,'viewer');
  const invite=page.locator('form[action="/api/wakaply/invite"]');
  await invite.getByLabel('Email address').fill(address);await invite.getByLabel('Role').selectOption('viewer');
  await invite.getByRole('button',{name:'Create invitation link'}).click();
  const link=page.locator('a[href*="/account/invite?token="]');await expect(link).toBeVisible();
  const href=await link.getAttribute('href');if(!href)throw Error('Invitation link not issued');
  await viewer.goto(href);await viewer.getByRole('button',{name:'Accept invitation'}).click();
  await expect(viewer.getByRole('heading',{level:1,name:'Workspace Fixture North'})).toBeVisible();
  await viewer.goto(orgPath('/missed-sales',first));
  await expect(viewer.getByRole('button',{name:'Export as CSV'})).toHaveCount(0);
  await expect(viewer.getByRole('link',{name:'Record missed sale'})).toHaveCount(0);
  await viewer.goto(orgPath('/missed-sales/new',first));
  await expect(viewer.getByText('Your role can view missed sales but cannot record or edit them.')).toBeVisible();
  await viewer.goto(orgPath('/settings',first));
  await expect(viewer.getByText('Only owners and managers can edit this organization’s profile.')).toBeVisible();
  expect(await viewer.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await viewer.screenshot({path:info.outputPath('business-settings-viewer-mobile.png'),fullPage:true,caret:'initial'});
  await viewer.goto(orgPath('/members',second));
  await expect(viewer.getByText('Workspace Fixture South')).toHaveCount(0);
  const denied=viewer.getByRole('main').getByRole('alert')
   .and(viewer.getByText('You do not have permission for this action.',{exact:true}));
  await expect(denied).toBeVisible();
 }finally{await context.close();}
});

test('missed-sale records, filters and recurring summaries retain distinct budgets',async({page},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires isolated local test authentication, never live authentication.');
 await page.setViewportSize({width:1440,height:940});
 await account(page,'ledger');const id=await createOrg(page,'Workspace Fixture Ledger');
 await record(page,id,'Reusable packing crates','2','1200','NGN','unit');
 await record(page,id,'Reusable   Packing crates','3','2000','NGN','unit');
 await record(page,id,'reusable packing crates','','5','USD','day');
 await page.goto(orgPath('/recurring',id));
 const summary=page.locator('article.workspace-record').first();
 await expect(summary).toContainText('3 · Matching records');await expect(summary).toContainText('5 · 2 records state a quantity');
 await expect(summary).toContainText('NGN');await expect(summary).toContainText('1,200');await expect(summary).toContainText('2,000');
 await expect(summary).toContainText('USD');await expect(summary).toContainText('Per day');
 await page.screenshot({path:info.outputPath('business-recurring-desktop.png'),fullPage:true,caret:'initial'});
 await summary.getByRole('link',{name:'View supporting records'}).click();
 await expect(page).toHaveURL(url=>url.pathname===`/en${base}/missed-sales`&&url.searchParams.get('org')===id&&url.searchParams.has('match'));
 await expect(page.locator('article.workspace-record')).toHaveCount(3);
 const filters=page.locator('form.workspace-filters');await filters.getByLabel('Category').selectOption('food');
 await filters.getByLabel('Location').fill('Lagos');await filters.getByLabel('Urgency').selectOption('soon');
 await filters.getByLabel('From date').fill('2026-12-10');await filters.getByLabel('Through date').fill('2026-12-10');
 await filters.getByRole('button',{name:'Apply filters',exact:true}).click();
 await expect(page).toHaveURL(url=>url.pathname===`/en${base}/missed-sales`
  &&url.searchParams.get('org')===id&&url.searchParams.has('match')
  &&url.searchParams.get('category')==='food'&&url.searchParams.get('location')==='Lagos'
  &&url.searchParams.get('urgency')==='soon'&&url.searchParams.get('start')==='2026-12-10'
  &&url.searchParams.get('end')==='2026-12-10');
 await expect(page.locator('article.workspace-record')).toHaveCount(3);
 const row=page.locator('article.workspace-record').last();await expect(row).toContainText('Not granted');
 await row.getByRole('link',{name:'Edit',exact:true}).click();
 await page.getByLabel('Reason unavailable').fill('Supplier could not restock');
 await page.getByRole('button',{name:'Save changes'}).click();
 const edited=page.locator('article.workspace-record').filter({hasText:'Supplier could not restock'});await expect(edited).toBeVisible();
 await edited.getByText('Delete',{exact:true}).click();await edited.getByRole('button',{name:'Confirm'}).click();
 await expect(edited).toHaveCount(0);await expect(page.locator('article.workspace-record')).toHaveCount(2);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export as CSV'}).click();
 expect((await download).suggestedFilename()).toBe('wakaply-missed-sales.csv');
 await page.setViewportSize({width:375,height:850});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
 await page.screenshot({path:info.outputPath('business-missed-sales-mobile.png'),fullPage:true,caret:'initial'});
});
