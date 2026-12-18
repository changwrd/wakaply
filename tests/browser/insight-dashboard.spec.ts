import {test,expect,type Page} from '@playwright/test';
const fixture=process.env.PLAYWRIGHT_INSIGHTS_FIXTURE?JSON.parse(process.env.PLAYWRIGHT_INSIGHTS_FIXTURE) as {
 org:string;names:string[];needsEdit:string;owner:string;viewer:string;outsider:string;sessions:{refreshable:string;unrefreshable:string};
}:undefined;
const scope=(locale='en',view='overview')=>`/${locale}/workspace/business/insights?org=${fixture?.org}&view=${view}`;
async function signIn(page:Page,address:string){
 await page.goto('/en/account/signin');await page.getByLabel('Email address').fill(address);await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/workspace(?:\?|$)/);
}

test('isolated authenticated dashboard: confirm, compare, preserve totals and review at responsive sizes',async({page},info)=>{
 test.skip(!fixture,'Run the disposable insight preview harness.');
 await page.setViewportSize({width:1440,height:900});await signIn(page,fixture!.owner);await page.goto(scope());
 await expect(page.getByRole('heading',{name:'Demand insights',exact:true})).toBeVisible();
 await expect(page.getByText('AI analysis is disabled. Permission and review controls remain available.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Run analysis'})).toHaveCount(0);
 const exact=page.locator('details').filter({hasText:'Exact wording match'});
 await expect(exact.locator('summary').getByText(fixture!.names[0],{exact:true})).toHaveCount(2);
 await exact.locator('summary').focus();await exact.locator('summary').press('Enter');
 await expect(exact.getByText('Record A',{exact:true})).toBeVisible();
 await expect(exact.getByText('Record B',{exact:true})).toBeVisible();
 await expect(exact.getByText('Supplier did not stock this fictional item',{exact:true})).toHaveCount(2);
 await exact.getByRole('button',{name:'Confirm as equivalent'}).click();
 await expect(page.locator('details summary').getByText('Confirmed equivalent demand')).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:'Confirmed as equivalent'})).toBeVisible();
 await expect(page.getByText('This pair contributes to confirmed totals.',{exact:false})).toBeVisible();
 await expect(page.getByText('You',{exact:true})).toBeVisible();
 await page.goto(scope('en','suggested'));
 const ai=page.locator('details').filter({hasText:'AI-assisted suggestion'});
 await expect(ai.locator('summary')).toContainText(fixture!.names[1]);await ai.locator('summary').click();
 await ai.getByRole('button',{name:'Mark as related'}).click();await expect(page.locator('details summary').getByText('Related demand',{exact:true})).toBeVisible();
 await page.goto(scope());
 const finding=page.locator('article.insight-finding');await expect(finding).toHaveCount(1);
 await expect(finding.getByText(/USD\s*730\.00/)).toBeVisible();await expect(finding.getByText(/USD\s*240\.00.*USD\s*250\.00/)).toBeVisible();
 await expect(finding.getByText('Units were not recorded',{exact:false})).toBeVisible();
 await expect(finding.getByRole('link',{name:fixture!.names[1]})).toBeVisible();
 await expect(finding.getByText(/USD\s*230\.00/)).toHaveCount(0);
 await expect(page.getByText('No suggestions awaiting review.')).toBeVisible();
 for(const [width,height,locale] of [[1440,900,'en'],[1366,900,'en'],[1024,860,'en'],[768,900,'en'],[375,790,'en'],[320,790,'en'],[320,790,'ar'],[320,790,'he']] as const){
  await page.setViewportSize({width,height});await page.goto(scope(locale));
  await expect(page.locator('html')).toHaveAttribute('dir',locale==='en'?'ltr':'rtl');await expect(page.locator('.insight-finding')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath(`insights-${locale}-${width}.png`),fullPage:true});
  if(width===320){
   await page.locator('.insight-finding').locator('a').last().click();
   await expect(page.locator('.insight-comparison')).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   await page.screenshot({path:info.outputPath(`evidence-${locale}-320.png`),fullPage:true});
  }
 }
 await page.goto(scope());const more=page.locator('.insight-more > summary');
 await more.focus();await expect(more).toBeFocused();await more.press('Space');
 await expect(page.locator('.insight-more')).toHaveAttribute('open','');
 await expect(page.getByRole('link',{name:'Analysis history',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Analysis history',exact:true}).click();
 await expect(page).toHaveURL(/view=history/);
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setDeviceMetricsOverride',{width:720,height:450,deviceScaleFactor:2,mobile:false});
 await page.goto(scope());expect(await page.evaluate(()=>[innerWidth,devicePixelRatio])).toEqual([720,2]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(720);
 await page.screenshot({path:info.outputPath('insights-en-effective-200-percent.png'),fullPage:true});
 await cdp.send('Emulation.clearDeviceMetricsOverride');await cdp.detach();
 await page.goto(scope('en','history'));await expect(page.getByText('Analysis finished',{exact:true})).toBeVisible();
 await expect(page.getByText('Records considered',{exact:true})).toBeVisible();await expect(page.getByText('Started by',{exact:false})).toBeVisible();
 await page.goto(scope('en','consent'));
 const needs=page.locator('details').filter({hasText:fixture!.names[2]});await needs.locator('summary').click();
 await needs.getByRole('link',{name:'Edit missed sale'}).click();
 await page.getByLabel('Permission for anonymized analysis').check();await page.getByRole('button',{name:'Save changes'}).click();
 await expect(page).toHaveURL(/view=consent/);await expect(page.getByRole('button',{name:'Grant permission'})).toBeVisible();
 await expect(page.getByLabel('I am authorized and agree to this external processing.')).not.toBeChecked();
 await page.goto(scope());await page.locator('.insight-finding').getByRole('link',{name:'Review evidence'}).click();
 await page.getByRole('button',{name:'Reopen review'}).click();await expect(page.locator('details summary').getByText('Awaiting review')).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:'Review reopened.'})).toBeVisible();
 await page.goto(scope());await expect(page.locator('.insight-finding')).toHaveCount(0);
 const reopened=page.locator('details').filter({hasText:'Exact wording match'});
 await reopened.locator('summary').click();await reopened.getByRole('button',{name:'Confirm as equivalent'}).click();
 await expect(page.getByRole('status').filter({hasText:'Confirmed as equivalent'})).toBeVisible();
 await page.goto(scope('en','consent'));const records=page.locator('details').filter({hasText:fixture!.names[0]});
 await expect(records).toHaveCount(2);await expect(records.first().locator('summary').textContent()).not.toEqual(await records.last().locator('summary').textContent());
 await records.first().locator('summary').click();await records.first().getByRole('button',{name:'Revoke permission'}).click();
 await expect(page.getByText('Revoked',{exact:true})).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:'Permission revoked.'})).toBeVisible();
 await page.goto(scope());await expect(page.locator('.insight-finding')).toHaveCount(0);
});

test('expired Supabase access rotates on navigation; rejected refresh preserves the sign-in destination',async({page,baseURL})=>{
 test.skip(!fixture,'Run the disposable insight preview harness.');
 const install=async(value:string)=>{
  await page.context().clearCookies();
  await page.context().addCookies([{name:'wakaply_session',value,url:baseURL!,httpOnly:true,sameSite:'Lax'}]);
 };
 await install(fixture!.sessions.refreshable);
 await page.goto(scope('ar','history'));
 await expect(page.getByRole('heading',{name:'رؤى الطلب',exact:true})).toBeVisible();
 expect((await page.context().cookies()).some(c=>c.name==='wakaply_session'&&c.value!==fixture!.sessions.refreshable)).toBe(true);
 await page.goto(scope('he','confirmed'));
 await expect(page.getByRole('heading',{name:'תובנות ביקוש',exact:true})).toBeVisible();
 await install(fixture!.sessions.unrefreshable);
 await page.goto(scope('en','history'));
 await expect(page).toHaveURL(url=>url.pathname==='/en/account/signin'&&url.searchParams.get('returnTo')===scope('en','history'));
 await expect(page.getByText('Your session has expired. Sign in again to return to your workspace.')).toBeVisible();
 await page.getByLabel('Email address').fill(fixture!.owner);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(url=>url.pathname+url.search===scope('en','history'));
});

test('viewers have no mutation controls and outsiders cannot read another tenant dashboard',async({page})=>{
 test.skip(!fixture,'Run the disposable insight preview harness.');
 await signIn(page,fixture!.viewer);await page.goto(scope('en','history'));
 await expect(page.getByText('Only owners and managers can run analysis or decide relationships.')).toBeVisible();
 await expect(page.getByText('Started by',{exact:false})).toHaveCount(0);
 await page.goto(scope('en','consent'));await expect(page.locator('form[action="/api/wakaply/insight-consent"]')).toHaveCount(0);
 await page.context().clearCookies();await signIn(page,fixture!.outsider);await page.goto(scope());
 await expect(page.getByText('You do not have permission for this action.')).toBeVisible();
 await expect(page.getByText(fixture!.names[0],{exact:false})).toHaveCount(0);
});
