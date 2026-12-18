import {test,expect,type Page} from '@playwright/test';
import {mkdirSync} from 'node:fs';
mkdirSync('test-results/phase341-browser',{recursive:true});
const fixture=process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE?JSON.parse(process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE) as {
 admin:string;contributor:string;source:string;topic:string;country:string;period:string;
}:undefined;
async function signIn(page:Page,address:string){
 await page.goto('/en/account/signin');
 await page.getByLabel('Email address').fill(address);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/workspace(?:\?|$)/);
}

test('public evidence acceptance: threshold, publication, withdrawal, and sanitized feed',async({page})=>{
 test.skip(!fixture,'Run the disposable public-evidence preview harness.');
 await signIn(page,fixture!.admin);
 const admin='/en/workspace/admin?evidenceState=all#public-evidence';
 await page.goto(admin);
 await expect(page.getByRole('heading',{name:'Evidence review',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Aggregate readiness',exact:true})).toBeVisible();
 const unpublished=await page.request.get('/api/evidence/findings');
 expect(unpublished.status()).toBe(200);expect(await unpublished.json()).toEqual({findings:[]});
 const group=page.locator('article').filter({hasText:'Food storage equipment'}).filter({hasText:'Nigeria'})
  .filter({has:page.getByRole('button',{name:'Publish sealed aggregate'})});
 await expect(group).toHaveCount(1);
 await group.getByLabel(/I approve this public release/).check();
 await group.getByRole('button',{name:'Publish sealed aggregate'}).click();
 await expect(page).toHaveURL(/\/en\/workspace\/admin\?evidenceState=all&state=done/);
 await expect(page.getByRole('status').filter({hasText:'Changes saved'})).toBeVisible();
 const published=await page.request.get('/api/evidence/findings');
 const body=await published.json();expect(body.findings).toHaveLength(1);
 expect(Object.keys(body.findings[0]).sort()).toEqual(['budget','calculation','country','coverage','id','limitation','reviewedOn','source','topic','windowEnd','windowStart'].sort());
 expect(body.findings[0].topic).toBe(fixture!.topic);expect(body.findings[0].country).toBe(fixture!.country);
 expect(JSON.stringify(body)).not.toContain(fixture!.source);
 await page.screenshot({path:'test-results/phase341-browser/evidence-admin-published.png',fullPage:true});

 await page.context().clearCookies();await signIn(page,fixture!.contributor);
 await page.goto(`/en/workspace/requests/new?edit=${fixture!.source}`);
 await expect(page.getByRole('heading',{name:'Public demand evidence',exact:true})).toBeVisible();
 await expect(page.getByText('Your original request stays private.',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Withdraw aggregation permission'}).click();
 await expect(page).toHaveURL(new RegExp(`/en/workspace/requests/new\\?edit=${fixture!.source}&state=done`));
 await expect(page.getByRole('status').filter({hasText:'Changes saved'})).toBeVisible();
 const withdrawn=await page.request.get('/api/evidence/findings');
 expect(await withdrawn.json()).toEqual({findings:[]});
 await page.screenshot({path:'test-results/phase341-browser/evidence-contributor-withdrawn.png',fullPage:true});
});

test('Arabic and Hebrew public-evidence administration fit RTL mobile layouts',async({page})=>{
 test.skip(!fixture,'Run the disposable public-evidence preview harness.');
 await signIn(page,fixture!.admin);
 for(const [locale,heading] of [['ar','مراجعة الأدلة'],['he','בדיקת ראיות']] as const){
  await page.setViewportSize({width:320,height:790});
  await page.goto(`/${locale}/workspace/admin?evidenceState=all#public-evidence`);
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({path:`test-results/phase341-browser/evidence-admin-${locale}-320.png`,fullPage:true});
 }
});
