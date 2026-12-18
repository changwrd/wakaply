import {test,expect} from '@playwright/test';

test('Phase 2 account entrypoints fit mobile RTL and leave the fictional workflow available',async({page},info)=>{
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.setViewportSize({width:375,height:850});
 for(const [name,route] of [['registration','/en/account/signup'],['sign-in','/en/account/signin'],['personal-workspace','/en/workspace']]){
  await page.goto(route);await expect(page.getByRole('heading',{level:1})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if(!process.env.PLAYWRIGHT_TEST_AUTH)await page.screenshot({path:info.outputPath(`${name}-unconfigured.png`),fullPage:true,caret:'initial'});
 }
 await page.goto('/ar/account/signin');await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.getByRole('heading',{name:'تسجيل الدخول'})).toBeVisible();
 await page.goto('/en/discover');await expect(page.getByRole('link',{name:'View report: Affordable shared cold storage'})).toBeVisible();
 expect(errors).toEqual([]);
});

test('test-only verified registration, recovery, sign-out and local import',async({page,baseURL},info)=>{
 test.skip(process.env.PLAYWRIGHT_TEST_AUTH!=='on','Requires isolated test authentication and migrated wakaply_dev or wakaply_test');
 const origin=new URL(baseURL!).origin;
 const submit=async(action:string,label:string,tab=page)=>{
  const path=`/api/wakaply/${action}`;
  const pending=tab.waitForResponse(response=>response.url()===`${origin}${path}`&&response.request().method()==='POST');
  await tab.locator(`form[action="${path}"]`).getByRole('button',{name:label,exact:true}).click();
  const response=await pending;
  const headers=await response.request().allHeaders();
  expect(headers.origin,`${action} Origin`).toBe(origin);
  expect(headers.referer,`${action} Referer`).toBe(`${origin}/`);
  expect(response.status(),`${action} response`).toBe(303);
  return response;
 };
 const email=`playwright-${Date.now()}-${info.workerIndex}@example.invalid`,password='Test-only initial password!';
 await page.goto('/en/account/signup');await expect(page.getByText('Local test authentication. No real email is sent.')).toBeVisible();
 await page.screenshot({path:info.outputPath('registration.png'),fullPage:true,caret:'initial'});
 await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill(password);
 const signup=await submit('signup','Create an account');
 expect((await signup.headersArray()).some(h=>h.name.toLowerCase()==='set-cookie'&&h.value.startsWith('wakaply_test_verify=')&&/; HttpOnly/i.test(h.value))).toBe(true);
 await expect(page).toHaveURL(/\/account\/signup\?state=mailNotice$/);
 await page.getByRole('link',{name:'Open local test link'}).click();await submit('verify','Verify email');
 await expect(page.getByRole('heading',{name:'Personal workspace'})).toBeVisible();
 await page.getByRole('link',{name:'My requests',exact:true}).click();
 await expect(page.getByRole('heading',{name:'My requests',exact:true})).toBeVisible();
 await page.evaluate(()=>localStorage.setItem('wakaply.needs.v1',JSON.stringify([{id:crypto.randomUUID(),createdAt:new Date().toISOString(),description:'A secure deposit box for produce',type:'service',country:'NG',city:'Lagos',quantity:'',budget:'',currency:'NGN',urgency:'flexible',additional:'',sharing:'private'}])));
 await page.reload();await expect(page.getByRole('heading',{name:'A secure deposit box for produce'})).toHaveCount(0);
 await page.getByText('Import from this device',{exact:true}).click();await page.getByText('A secure deposit box for produce',{exact:true}).click();
 await page.getByLabel('I choose to copy only this entry to the workspace.').check();await submit('signal-import','Confirm');
 await expect(page.getByRole('heading',{name:'A secure deposit box for produce'})).toBeVisible();
 await page.screenshot({path:info.outputPath('requests-import.png'),fullPage:true,caret:'initial'});
 await submit('signout','Sign out');await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible();
 await page.screenshot({path:info.outputPath('sign-in.png'),fullPage:true,caret:'initial'});
 await page.goto('/en/workspace/business');await expect(page).toHaveURL(url=>url.pathname==='/en/account/signin');
 // A different signup in this browser must keep its preview while this tab requests recovery.
 const other=await page.context().newPage();
 try{
  await other.goto('/en/account/signup');
  await other.getByLabel('Email address').fill(`other-${email}`);
  await other.getByLabel('Password',{exact:true}).fill(password);
  await submit('signup','Create an account',other);
  await expect(other).toHaveURL(/\/account\/signup\?state=mailNotice$/);
  await expect(other.getByRole('link',{name:'Open local test link'})).toBeVisible();

  await Promise.all([page.waitForURL(/\/account\/recover$/),page.getByRole('link',{name:'Recover password'}).click()]);
  await expect(page.getByRole('heading',{name:'Recover password'})).toBeVisible();
  const recoveryEmail=page.locator('form[action="/api/wakaply/recover"]').getByLabel('Email address');
  await expect(recoveryEmail).toBeEditable();
  await recoveryEmail.fill(`other-${email}`); // An unverified account must get the same generic response, no link.
  await submit('recover','Recover password');
  await expect(page).toHaveURL(/\/account\/recover\?state=mailNotice$/);
  await expect(page.getByRole('link',{name:'Open local test link'})).toHaveCount(0);
  await recoveryEmail.fill(email);
  await expect(recoveryEmail).toHaveValue(email);
  await submit('recover','Recover password');
  await expect(page).toHaveURL(/\/account\/recover\?state=mailNotice$/);
  await expect(page.getByRole('link',{name:'Open local test link'})).toBeVisible();
  await other.reload();
  await expect(other.getByRole('link',{name:'Open local test link'})).toBeVisible();
 }finally{await other.close();}
 await page.getByRole('link',{name:'Open local test link'}).click();await submit('verify','Verify email');
 await page.getByLabel('Password',{exact:true}).fill('Test-only replacement password!');await submit('reset','Reset password');
 await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill('Test-only replacement password!');await submit('signin','Sign in');
 await expect(page.getByRole('heading',{name:'Personal workspace'})).toBeVisible();
});
