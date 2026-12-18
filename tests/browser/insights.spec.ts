import {test,expect} from '@playwright/test';

const insights='/workspace/business/insights';
test('demand insights does not expose consent or analysis to signed-out visitors',async({request})=>{
 const response=await request.get(`/fr${insights}`,{maxRedirects:0});
 if(response.status()===307)expect(response.headers().location).toMatch(/\/fr\/account\/signin/);
 else{
  expect(response.ok()).toBe(true);const html=await response.text();
  expect(html).not.toContain('/api/wakaply/insight-consent');expect(html).not.toContain('/api/wakaply/insight-analyze');
 }
 const unauthorized=await request.post('/api/wakaply/insight-analyze',{form:{locale:'en','external-confirm':'on'}});
 expect(unauthorized.status()).toBe(403);
});

test('the public evidence feed is disabled and non-cacheable by default',async({request})=>{
 const response=await request.get('/api/evidence/findings');
 expect(response.status()).toBe(200);
 expect(response.headers()['cache-control']).toBe('private, no-store, max-age=0');
 expect(response.headers()['x-content-type-options']).toBe('nosniff');
 expect(response.headers()['x-robots-tag']).toBe('noindex');
 expect(await response.json()).toEqual({findings:[]});
});

test('an owner can grant and revoke structured consent with AI off; localized RTL fits 320px',async({page},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires isolated test authentication; never uses live authentication.');
 await page.setViewportSize({width:1440,height:940});
 const email=`insights-${Date.now()}@example.invalid`;
 await page.goto('/en/account/signup');
 await expect(page.getByText('Local test authentication. No real email is sent.')).toBeVisible();
 await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill('An isolated workspace password!');
 await page.getByRole('button',{name:'Create an account'}).click();await page.getByRole('link',{name:'Open local test link'}).click();
 await page.getByRole('button',{name:'Verify email'}).click();await expect(page).toHaveURL(/\/workspace$/);
 await page.goto('/en/workspace/business/settings');
 const create=page.locator('form[action="/api/wakaply/org-create"]');
 await create.getByLabel('Organization name').fill('Consent Workspace Fixture');await create.getByRole('button',{name:'Create organization'}).click();
 await expect(page.getByRole('heading',{name:'Consent Workspace Fixture',level:1})).toBeVisible();
 const org=new URL(page.url()).searchParams.get('org');expect(org).toBeTruthy();
 await page.goto(`/en/workspace/business/missed-sales/new?org=${org}`);
 const form=page.locator('form[action="/api/wakaply/sale-save"]');
 await form.getByLabel('Requested product or service').fill('Equipment for preserving produce');
 await form.getByLabel('Reason unavailable').fill('Fixture stock exhausted');
 await form.getByLabel('Country').selectOption('NG');await form.getByLabel('City or approximate location').fill('Lagos');
 await form.getByLabel('Permission for anonymized analysis').check();
 await form.getByRole('button',{name:'Record missed sale'}).click();await expect(page.getByRole('status')).toContainText('Changes saved');
 const link=page.getByRole('navigation',{name:'Business workspace navigation'}).getByRole('link',{name:'Demand insights'});
 await link.click();await expect(link).toHaveAttribute('aria-current','page');
 await expect(page.getByText('AI analysis is disabled. Permission and review controls remain available.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Run analysis'})).toHaveCount(0);
 await page.screenshot({path:info.outputPath('insights-desktop.png'),fullPage:true});
 await page.getByText('More views',{exact:true}).click();await page.getByRole('link',{name:'External processing permission'}).click();
 await page.getByText('Equipment for preserving produce',{exact:false}).click();
 const consent=page.locator('form[action="/api/wakaply/insight-consent"]');
 await consent.getByLabel('Intended purpose').selectOption('preserve');await consent.getByLabel('Relevant feature').selectOption('portable');
 await consent.getByLabel('I am authorized and agree to this external processing.').check();
 await consent.getByRole('button',{name:'Grant permission'}).click();
 await expect(page.getByRole('status').filter({hasText:'Changes saved'})).toBeVisible();
 await expect(page.getByText('Missing external processing consent: 0')).toBeVisible();
 await page.getByText('Equipment for preserving produce',{exact:false}).click();await consent.getByRole('button',{name:'Revoke permission'}).click();
 await expect(page.getByText('Missing external processing consent: 1')).toBeVisible();
 await page.setViewportSize({width:320,height:780});await page.goto(`/ar${insights}?org=${org}`);
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.getByRole('heading',{name:'رؤى الطلب',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.screenshot({path:info.outputPath('insights-ar-320.png'),fullPage:true});
});
