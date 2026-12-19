import {test,expect} from '@playwright/test';

test('Google UI is localized without activating OAuth in local test mode',async({page})=>{
 await page.goto('/fr/account/signin');
 const button=page.getByRole('button',{name:'Continuer avec Google'});
 await expect(button).toBeVisible();
 if(await page.getByText('La connexion avec Google n’est pas activée dans cet environnement.').isVisible())await expect(button).toBeDisabled();
 await page.goto('/ja/account/signup');
 await expect(page.getByRole('button',{name:'Google で続行'})).toBeVisible();
});

test('the unprefixed OAuth callback rejects a forged code without an unsafe redirect or session',async({request,baseURL})=>{
 const head=await request.head('/auth/callback?code=forged-example-oauth-code',{maxRedirects:0});
 expect(head.status()).toBe(405);
 const response=await request.get('/auth/callback?code=forged-example-oauth-code&next=https://example.invalid&locale=ar',{maxRedirects:0});
 if(response.status()===503){ // An unconfigured app has no trusted redirect origin.
  expect(response.headers()['location']).toBeUndefined();return;
 }
 expect(response.status()).toBe(303);
 const location=new URL(response.headers()['location']);
 expect(location.origin).toBe(new URL(baseURL!).origin);
 expect(location.pathname+location.search).toMatch(/^\/en\/account\/signin\?state=google(?:Failed|Unavailable)$/);
 expect(response.headers()['cache-control']).toContain('no-store');
 expect(response.headers()['referrer-policy']).toBe('no-referrer');
 expect((await response.headersArray()).some(h=>h.name.toLowerCase()==='set-cookie'&&h.value.startsWith('wakaply_session='))).toBe(false);
});
