import {expect,test,type Page} from '@playwright/test';
const origin=process.env.PLAYWRIGHT_AUTH_ORIGIN;
const email=process.env.PLAYWRIGHT_AUTH_EMAIL;
test.skip(!origin||!email,'Run the disposable MFA preview harness.');
const signIn=async(page:Page)=>{
 await page.context().clearCookies();await page.goto('/en/account/signin');
 await page.getByLabel('Email address').fill(email!);
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(/\/en\/workspace(?:\?|$)/);
};
test('MFA enrollment, invalid and expired codes, successful verification, and duplicate prevention',async({page},info)=>{
 await signIn(page);
 await page.goto('/en/workspace/admin');await expect(page).toHaveURL(/\/account\/mfa/);
 await expect(page.getByText('Verify this session before accessing administration.')).toBeVisible();
 await expect(page.getByRole('heading',{name:'Two-step verification'})).toBeVisible();
 await expect(page.getByText('Add an authenticator app to protect your account with a second step.')).toBeVisible();
 await expect(page.getByRole('link',{name:'Create an account'})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Recover password'})).toHaveCount(0);
 await page.getByRole('button',{name:'Add authenticator app'}).click();
 await expect(page.getByAltText('Authenticator setup QR code')).toBeVisible();
 expect(await page.getByAltText('Authenticator setup QR code').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 await expect(page.getByText('Scan this code with your authenticator app, then enter the six-digit code it shows.')).toBeVisible();
 await page.getByText('Enter a setup key instead').click();
 await expect(page.getByText('JBSWY3DPEHPK3PXP')).toBeVisible();
 await page.getByText('Enter a setup key instead').click();
 await page.screenshot({path:info.outputPath('enrollment-fictional.png'),fullPage:true});
 const duplicate=await page.request.post('/api/wakaply/mfa-enroll',{headers:{origin:origin!},
  form:{locale:'en',from:'mfa',returnTo:'/en/workspace/admin'},maxRedirects:0});
 expect(duplicate.headers().location).toContain('state=mfaDuplicate');
 const input=page.getByLabel('Authenticator code');
 await expect(input).toHaveAttribute('inputmode','numeric');await expect(input).toHaveAttribute('autocomplete','one-time-code');
 await input.click();await page.keyboard.type('000111');await expect(input).toHaveValue('000111');
 await page.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(page.getByText('That code did not match. Check your authenticator and try again.')).toBeVisible();
 await input.fill('654321');await page.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(page.getByText('That code has expired. Generate a new code and try again.')).toBeVisible();
 await input.evaluate(el=>{const data=new DataTransfer();data.setData('text/plain','１２３ ４５６');
  el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));});
 await expect(input).toHaveValue('123456');await page.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(page.getByText('This session has passed two-step verification.')).toBeVisible();
 expect(await page.content()).not.toContain('JBSWY3DPEHPK3PXP');
 await page.getByRole('link',{name:'Continue to administration'}).click();
 await expect(page).toHaveURL(/\/workspace\/admin/);
 await expect(page.getByRole('heading',{name:'Administration'})).toBeVisible();
 await page.goto('/en/account/mfa?from=profile');
 await expect(page.getByText('This session has passed two-step verification.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Add authenticator app'})).toHaveCount(0);
 await page.screenshot({path:info.outputPath('mfa-verified.png'),fullPage:true});
 await page.setViewportSize({width:320,height:780});
 await expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.screenshot({path:info.outputPath('mfa-verified-320.png'),fullPage:true});
});
test('configured verification state uses friendly names and hides the selector for one factor',async({page},info)=>{
 await signIn(page);await page.goto('/en/account/mfa');
 await expect(page.getByText('Enter the six-digit code from your authenticator app to continue.')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Authenticator app'})).toHaveCount(0);
 await expect(page.locator('.auth-card').getByText('Wakaply',{exact:true})).toBeVisible();
 await expect(page.locator('input[name="factor"]')).toHaveValue(/^[A-Za-z0-9_-]{43}$/);
 await page.getByLabel('Authenticator code').fill('000000');
 await page.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(page.getByText('That code did not match. Check your authenticator and try again.')).toBeVisible();
 for(const [locale,width] of [['ar',375],['he',320]] as const){
  await page.setViewportSize({width,height:800});await page.goto(`/${locale}/account/mfa`);
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.locator('input[name="code"]')).toBeVisible();
  await expect(page.locator('.mfa-code-field')).toHaveAttribute('dir','ltr');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath(`mfa-${locale}-${width}.png`),fullPage:true});
 }
});
test('protected administration preserves a safe localized return destination',async({page})=>{
 const target='/ar/workspace/admin/clusters?country=NG&period=2024-10-01';
 await page.context().clearCookies();await page.goto(target);
 await expect(page).toHaveURL(/\/ar\/account\/signin\?returnTo=/);
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await page.getByLabel('البريد الإلكتروني').fill(email!);
 await page.getByLabel('كلمة المرور',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'تسجيل الدخول'}).click();
 await expect(page).toHaveURL(/\/ar\/account\/mfa/);
 expect(new URL(page.url()).searchParams.get('returnTo')).toBe(target);
 await page.getByLabel('رمز المصادقة').fill('123456');
 await page.locator('form[action="/api/wakaply/mfa-verify"] button').click();
 await page.locator('.auth-card a').click();
 await expect(page).toHaveURL(url=>url.pathname+url.search===target);
});
test('account layouts at desktop, tablet and narrow RTL mobile widths',async({page},info)=>{
 for(const [width,locale,mode] of [[1440,'en','signin'],[768,'en','signup'],[375,'ar','recover'],[320,'he','signin']] as const){
  await page.setViewportSize({width,height:840});await page.goto(`/${locale}/account/${mode}`);
  await expect(page.getByRole('heading',{level:1})).toBeVisible();
  expect(await page.locator('html').getAttribute('dir')).toBe(locale==='en'?'ltr':'rtl');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath(`${mode}-${locale}-${width}.png`),fullPage:true});
 }
});
test('registration and recovery keep generic outcomes, and recovery enables password reset',async({page},info)=>{
 await page.goto('/en/account/signup');
 await page.getByLabel('Email address').fill('new-mfa-fixture@example.invalid');
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture password!');
 await page.getByRole('button',{name:'Create an account'}).click();
 await expect(page.getByRole('status')).toContainText('If eligible, check your inbox for the next step.');
 await page.getByRole('link',{name:'Recover password'}).click();
 await expect(page).toHaveURL(/\/en\/account\/recover$/);
 await page.getByLabel('Email address').fill(email!);
 await page.getByRole('button',{name:'Recover password'}).click();
 await expect(page.getByRole('status')).toContainText('If eligible, check your inbox for the next step.');
 await page.goto('/en/account/verify?type=recovery&token_hash=fictional-recovery-token');
 await page.getByRole('button',{name:'Verify email'}).click();
 await expect(page).toHaveURL(/\/en\/account\/reset$/);
 await page.setViewportSize({width:375,height:800});
 await page.screenshot({path:info.outputPath('reset-en-375.png'),fullPage:true});
 await page.getByLabel('Password',{exact:true}).fill('Isolated fixture replacement!');
 await page.getByRole('button',{name:'Reset password'}).click();
 await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible();
 await expect(page.getByRole('status')).toContainText('Changes saved');
});
