import {test,expect} from '@playwright/test';

const paths=['/workspace','/workspace/requests','/workspace/requests/new','/workspace/saved','/workspace/profile','/workspace/business','/workspace/admin'];

test('workspace routes do not expose protected content to signed-out visitors',async({page,request,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 const signIn=await (await request.get('/en/account/signin')).text();
 const configured=!signIn.includes('Accounts and persistent workspaces are not configured');
 for(const path of paths){
  const response=await request.get(`/fr${path}`,{maxRedirects:0});
  if(configured&&response.status()===307){
   expect(new URL(response.headers().location,origin).pathname).toBe('/fr/account/signin');
  }else{
   // A streamed Next.js redirect can start with 200; no protected HTML should be in that response.
   expect(response.ok(),path).toBe(true);
   const html=await response.text();expect(html).not.toContain('workspace-signout');expect(html).not.toContain('action="/api/wakaply/moderate"');
   if(configured){
    await page.goto(`/fr${path}`,{waitUntil:'domcontentloaded'});
    await expect(page).toHaveURL(url=>url.pathname==='/fr/account/signin');
   }
  }
 }
});

async function createAccount(page:import('@playwright/test').Page,tag:string){
 const email=`workspace-${tag}-${Date.now()}@example.invalid`;
 await page.goto('/en/account/signup');
 await expect(page.getByText('Local test authentication. No real email is sent.')).toBeVisible();
 await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill('Workspace test password!');
 await page.getByRole('button',{name:'Create an account'}).click();await page.getByRole('link',{name:'Open local test link'}).click();await page.getByRole('button',{name:'Verify email'}).click();
 await expect(page.getByRole('heading',{name:'Personal workspace'})).toBeVisible();
 return email;
}

test('authenticated workspace navigation, profile and saved reports',async({page},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires the explicitly enabled local test provider; never uses live authentication.');
 await page.setViewportSize({width:1440,height:940});
 const email=await createAccount(page,'profile');
 const nav=page.getByRole('navigation',{name:'Workspace navigation'});
 await expect(nav.getByRole('link',{name:'Overview',exact:true})).toHaveAttribute('aria-current','page');
 await expect(nav.getByRole('link',{name:'Administration'})).toHaveCount(0);
 await expect(page.locator('form[action="/api/wakaply/signal-save"]')).toHaveCount(0);
 await page.screenshot({path:info.outputPath('authenticated-overview-desktop.png'),fullPage:true,caret:'initial'});
 await nav.getByRole('link',{name:'Profile settings'}).click();
 await expect(page).toHaveURL(/\/workspace\/profile$/);
 await expect(nav.getByRole('link',{name:'Profile settings'})).toHaveAttribute('aria-current','page');
 const profile=page.locator('form[action="/api/wakaply/profile"]');
 await expect(profile.getByLabel('Verified email address')).toHaveValue(email);
 await expect(profile.getByLabel('Verified email address')).not.toBeEditable();
 await profile.getByLabel('Display name').fill('Ada Okafor');await profile.getByLabel('Language').selectOption('fr');
 await profile.getByRole('button',{name:'Save changes'}).click();
 await expect(page).toHaveURL(/\/fr\/workspace\/profile\?state=done$/);
 await expect(profile.getByLabel('Nom affiché')).toHaveValue('Ada Okafor');
 await profile.getByLabel('Langue').selectOption('en');await profile.getByRole('button',{name:'Enregistrer les modifications'}).click();
 await expect(page).toHaveURL(/\/en\/workspace\/profile\?state=done$/);
 await page.screenshot({path:info.outputPath('authenticated-profile-desktop.png'),fullPage:true,caret:'initial'});
 await nav.getByRole('link',{name:'Overview',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Welcome, Ada Okafor'})).toBeVisible();

 await page.goto('/en/discover/shared-cold-storage');await page.getByRole('button',{name:'Save report'}).click();
 await expect(page).toHaveURL(/state=done/);
 await page.goto('/en/workspace/saved');await expect(nav.getByRole('link',{name:'Saved reports'})).toHaveAttribute('aria-current','page');
 const saved=page.getByRole('article').filter({hasText:'Affordable shared cold storage'});
 await expect(saved).toBeVisible();await saved.getByRole('link',{name:'View report'}).click();
 await expect(page).toHaveURL(/\/discover\/shared-cold-storage$/);await page.goBack();
 await expect(saved).toBeVisible();await page.screenshot({path:info.outputPath('authenticated-saved-desktop.png'),fullPage:true,caret:'initial'});
 await saved.getByRole('button',{name:'Remove saved report'}).click();await expect(page.getByText('Nothing saved yet')).toBeVisible();
 await page.setViewportSize({width:375,height:850});
 for(const path of ['/workspace','/workspace/saved','/workspace/profile']){
  await page.goto(`/en${path}`);await expect(page.getByRole('main').locator('h1')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path:info.outputPath(`authenticated-${path.replaceAll('/','-')}-mobile.png`),fullPage:true,caret:'initial'});
 }
 await page.goto('/en/workspace/admin');await expect(page.getByText('An assigned administrator role and verified second factor are required.')).toBeVisible();
 await expect(nav.getByRole('link',{name:'Administration'})).toHaveCount(0);
});

test('authenticated request creation, search, edits, fulfillment and deletion',async({page},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires the explicitly enabled local test provider; never uses live authentication.');
 await page.setViewportSize({width:1440,height:940});
 await createAccount(page,'requests');
 const nav=page.getByRole('navigation',{name:'Workspace navigation'});
 await nav.getByRole('link',{name:'My requests'}).click();
 await expect(page.getByRole('heading',{name:'My requests',exact:true})).toBeVisible();
 await page.getByRole('main').getByRole('link',{name:'Express a need'}).first().click();
 await expect(page).toHaveURL(/\/workspace\/requests\/new$/);
 await expect(nav.getByRole('link',{name:'My requests'})).toHaveAttribute('aria-current','page');
 const request='A lockable produce storage cabinet';
 await page.getByLabel('Describe what you need').fill(request);await page.getByLabel('Country').selectOption('NG');await page.getByLabel('City or approximate location').fill('Lagos');
 await page.getByRole('button',{name:'Save changes'}).click();
 await expect(page).toHaveURL(/\/workspace\/requests\?/);
 const record=page.getByRole('article').filter({hasText:request});await expect(record).toBeVisible();
 await page.getByLabel('Search requests').fill('lockable produce');await page.getByLabel('Request status').selectOption('draft');
 await page.getByRole('main').getByRole('button',{name:'Search',exact:true}).click();await expect(record).toBeVisible();
 await record.getByRole('link',{name:'Edit'}).click();await page.getByLabel('Describe what you need').fill(`${request} with shelves`);
 await page.getByRole('button',{name:'Save changes'}).click();await expect(record).toContainText('with shelves');
 await record.getByRole('button',{name:'Mark as fulfilled'}).click();await expect(record).toContainText('Fulfilled');
 await page.screenshot({path:info.outputPath('authenticated-requests-desktop.png'),fullPage:true,caret:'initial'});
 await page.setViewportSize({width:375,height:850});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
 await page.screenshot({path:info.outputPath('authenticated-requests-mobile.png'),fullPage:true,caret:'initial'});
 await record.getByText('Delete request',{exact:true}).click();await record.getByRole('button',{name:'Confirm'}).click();
 await expect(page.getByRole('heading',{name:'Withdrawn',exact:true})).toBeVisible();await expect(record).toHaveCount(0);
 await page.goto('/en/workspace/requests/new');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
 await page.screenshot({path:info.outputPath('authenticated-editor-mobile.png'),fullPage:true,caret:'initial'});
});
