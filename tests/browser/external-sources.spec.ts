import {test,expect,type Page} from '@playwright/test';
const fixture=process.env.PLAYWRIGHT_EXTERNAL==='on'&&process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE
 ?JSON.parse(process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE) as {admin:string;contributor:string;aal1:string}:null;
const path='/en/workspace/admin/external';
async function signIn(page:Page,email:string){
 await page.goto('/en/account/signin');
 await page.getByLabel('Email address').fill(email);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/workspace$/);
}
test('MFA admin inspects private mocked TED metadata; live sync stays disabled',async({page},info)=>{
 test.skip(!fixture,'Run the disposable external preview.');
 await signIn(page,fixture!.admin);
 await page.goto(path);
 await expect(page.getByRole('heading',{name:'External sources'})).toBeVisible();
 await expect(page.getByText('Sync disabled; existing imports remain private.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Synchronize TED'})).toHaveCount(0);
 await expect(page.getByText('Imported notices: 2',{exact:false})).toBeVisible();
 await expect(page.getByText('Duplicates: 1',{exact:false})).toBeVisible();
 await expect(page.getByText('No supported outcome',{exact:false})).toContainText('no-rece');
 await expect(page.getByText('External AI is disabled.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Interpret with AI',exact:true})).toHaveCount(0);
 await expect(page.getByText('AI-assisted interpretation',{exact:true})).toBeVisible();
 await expect(page.getByText('Not a verified fact; requires human review.',{exact:false})).toBeVisible();
 await expect(page.getByText('Human review: pending',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Accept interpretation',exact:true}).click();
 await expect(page.getByText('Human review: accepted',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Reopen review',exact:true}).click();
 await expect(page.getByText('Human review: pending',{exact:false})).toBeVisible();
 await expect(page.getByRole('link',{name:/Official notice.*123457-2026/}).first()).toHaveAttribute('href','https://ted.europa.eu/en/notice/-/detail/123457-2026');
 await expect(page.locator('main')).not.toContainText('fake-private');
 await expect(page.locator('main')).not.toContainText('Private Street');
 await page.screenshot({path:info.outputPath('external-desktop.png'),fullPage:true});
 await page.setViewportSize({width:320,height:800});
 for(const locale of ['ar','he']){
  await page.goto(`/${locale}/workspace/admin/external`);
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.getByRole('heading',{name:'TED',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({path:info.outputPath(`external-${locale}-320.png`),fullPage:true});
 }
});
test('viewers, AAL1 administrators and public routes cannot access imports',async({page})=>{
 test.skip(!fixture,'Run the disposable external preview.');
 await page.goto(path);
 await expect(page).toHaveURL(/\/en\/account\/signin\?returnTo=/);
 await signIn(page,fixture!.contributor);
 await page.goto(path);
 await expect(page.getByRole('heading',{name:'External sources'})).toBeVisible();
 await expect(page.locator('main')).not.toContainText('123456-2026');
 const response=await page.request.post('/api/wakaply/external-sync',{maxRedirects:0,headers:{origin:new URL(page.url()).origin},
  form:{locale:'en',from:'admin',day:new Date().toISOString().slice(0,10)}});
 expect(response.headers().location).toContain('state=forbidden');
 await page.context().clearCookies();await signIn(page,fixture!.aal1);
 await page.goto(path);
 await expect(page).toHaveURL(url=>url.pathname==='/en/account/mfa'&&url.searchParams.get('returnTo')===path);
 await page.context().clearCookies();
 await page.goto('/en/discover?view=published');
 await expect(page.locator('main')).not.toContainText('123456-2026');
 expect(await (await page.request.get('/api/evidence/findings')).json()).toEqual({findings:[]});
});
