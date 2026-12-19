import {expect,test,type Page} from '@playwright/test';
const fixture=process.env.PLAYWRIGHT_CLUSTER_REVIEW==='on'&&process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE
 ?JSON.parse(process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_FIXTURE) as {admin:string;contributor:string;source:string;country:string;period:string}:null;
const desk=(locale='en')=>`/${locale}/workspace/admin/clusters?country=${fixture?.country}&period=${fixture?.period}`;
const publication=process.env.PLAYWRIGHT_CLUSTER_PUBLICATION==='on';
async function signIn(page:Page,email:string){
 await page.context().clearCookies();await page.goto('/en/account/signin');
 await page.getByLabel('Email address').fill(email);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/workspace(?:\?|$)/);
}
test('consent, descriptor approval, exact candidates, pair decisions and five-member group review never publish',async({page,request},info)=>{
 test.skip(!fixture,'Run the disposable cluster review harness.');
 const {admin,contributor,source}=fixture!;
 await page.goto(desk());await expect(page).toHaveURL(/\/account\/signin/);
 await signIn(page,contributor);await page.goto(desk());
 await expect(page.getByText('This area is available only to assigned administrators.')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Inference descriptors'})).toHaveCount(0);
 const editor=`/en/workspace/requests/new?edit=${source}`;
 await page.goto(editor);
 const consent=page.locator('form[action="/api/wakaply/cluster-consent"]');
 await consent.getByLabel('Purpose').selectOption('preserve');
 await consent.getByLabel('Required feature').selectOption('battery_only');
 const optIn=consent.getByRole('checkbox');await expect(optIn).not.toBeChecked();await optIn.check();
 await consent.getByRole('button',{name:'Grant permission'}).click();
 await expect(page.getByRole('button',{name:'Revoke permission'})).toBeVisible();

 await signIn(page,admin);await page.goto('/en/workspace/admin');
 await page.getByRole('link',{name:'Cluster review'}).click();await expect(page.getByRole('heading',{name:'Cluster review'})).toBeVisible();
 await page.goto(desk());
 await expect(page.getByText('External AI is disabled.',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Run AI-assisted comparison'})).toHaveCount(0);
 await expect(page.getByText('Fictional cabinet with standardized requirements',{exact:false})).toHaveCount(0);
 const approvals=page.getByRole('button',{name:'Approve descriptors'});
 await expect(approvals).toHaveCount(2);
 await approvals.first().click();await expect(approvals).toHaveCount(1);
 await approvals.first().click();await expect(approvals).toHaveCount(0);
 await page.getByRole('button',{name:'Find exact matches only'}).click();
 await expect(page.getByText('Candidate generation finished. No evidence was published.')).toBeVisible();
 const pair=page.locator('.cluster-pair').first();
 await pair.locator('summary').click();
 await expect(pair.getByRole('heading',{name:'Record A'})).toBeVisible();
 await expect(pair.getByRole('heading',{name:'Record B'})).toBeVisible();
 await pair.getByRole('button',{name:'Reject',exact:true}).click();
 const rejected=page.locator('.cluster-pair').filter({has:page.locator('summary').filter({hasText:'Rejected'})});
 await rejected.locator('summary').click();await rejected.getByRole('button',{name:'Reopen review'}).click();
 const group=page.getByRole('region',{name:'Multi-record groups'});
 const prepare=group.locator('form[action="/api/wakaply/cluster-group-create"]');
 const members=prepare.locator('input[name="member"]');await expect(members).toHaveCount(5);
 for(const member of await members.all())await member.check();
 await prepare.getByLabel('I reviewed the evidence for compatibility.').check();
 await prepare.getByRole('button',{name:'Create group for review'}).click();
 await expect(group.getByText('Distinct contributors: 5')).toBeVisible();
 const decide=group.locator('form[action="/api/wakaply/cluster-group-review"]');
 await decide.getByLabel('I reviewed the evidence for compatibility.').check();
 await decide.getByRole('button',{name:'Confirm equivalence'}).click();
 await expect(group.getByRole('heading',{name:'Confirmed',exact:true})).toBeVisible();
 await expect(decide.getByRole('button',{name:'Reopen review'})).toBeVisible();
 await expect(page.getByRole('region',{name:'Audit history'})).toBeVisible();
 expect(await (await request.get('/api/evidence/findings')).json()).toEqual({findings:[]});
 await page.screenshot({path:info.outputPath('cluster-review-confirmed.png'),fullPage:true});
 const publish=group.locator('form[action="/api/wakaply/cluster-publish"]');
 if(publication){
  await expect(group.getByText('Ready for publication review',{exact:false})).toBeVisible();
  const check=publish.getByRole('checkbox');await expect(check).not.toBeChecked();await check.check();
  await publish.getByRole('button',{name:'Publish sealed aggregate'}).click();
  await expect(group.getByText('Aggregate readiness: Published',{exact:false})).toBeVisible();
  const response=await request.get('/api/evidence/findings');
  expect(response.headers()['cache-control']).toContain('no-store');
  const {findings}=await response.json();expect(findings).toHaveLength(1);
  expect(findings[0]).toMatchObject({topic:'food-storage',country:'NG',coverage:'5-9',calculation:'confirmed-cluster-country-quarter-v1',budget:null});
  expect(Object.keys(findings[0]).sort()).toEqual(['id','topic','country','windowStart','windowEnd','coverage','reviewedOn','source','calculation','limitation','budget'].sort());
  await page.screenshot({path:info.outputPath('cluster-publication.png'),fullPage:true});
 }else await expect(publish).toHaveCount(0);

 await signIn(page,contributor);await page.goto(editor);
 await page.getByRole('button',{name:'Revoke permission'}).click();
 await expect(consent).toHaveCount(0);
 await signIn(page,admin);await page.goto(desk());
 await expect(group.getByText(publication?'The sealed finding is withheld and cannot be republished.':
  'Evidence changed; this decision no longer counts.',{exact:false})).toBeVisible();
 expect(await (await request.get('/api/evidence/findings')).json()).toEqual({findings:[]});
 await expect(group.getByText('Distinct contributors: 5')).toHaveCount(0);
});
test('Arabic and Hebrew cluster review remains usable at 320 px',async({page},info)=>{
 test.skip(!fixture,'Run the disposable cluster review harness.');
 await signIn(page,fixture!.admin);await page.setViewportSize({width:320,height:800});
 for(const [locale,title] of [['ar','مراجعة المجموعات'],['he','סקירת קבוצות']] as const){
  await page.goto(desk(locale));
  await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({path:info.outputPath(`clusters-${locale}-320.png`),fullPage:true});
 }
});
test('mocked related and uncertain suggestions can be reviewed without becoming equivalent',async({page})=>{
 test.skip(!fixture,'Run the disposable cluster review harness.');
 await signIn(page,fixture!.admin);
 await page.goto(`/en/workspace/admin/clusters?country=FR&period=${fixture!.period}`);
 for(const [outcome,action] of [['Related demand','Mark as related'],['Insufficient evidence','Flag as insufficient']]){
  const row=page.locator('.cluster-pair').filter({has:page.locator('summary').filter({hasText:outcome})});
  await row.locator('summary').click();
  await expect(row.getByRole('button',{name:'Confirm equivalence'})).toHaveCount(0);
  await row.getByRole('button',{name:action}).click();
  await expect(row.locator('summary')).toContainText('Reviewed, not equivalent');
  await row.locator('summary').click();
  await row.getByRole('button',{name:'Reopen review'}).click();
  await expect(row.locator('summary')).toContainText('Awaiting review');
 }
});
