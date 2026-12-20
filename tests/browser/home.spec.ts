import {expect,test,type Page} from '@playwright/test';

function browserErrors(page:Page){
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error'||/hydrat|did not match|server.rendered/i.test(message.text()))errors.push(message.text());
 });
 return errors;
}

test('homepage examples, scenario, FAQ and map connect to working routes',async({page})=>{
 const errors=browserErrors(page);
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/en');
 const featured=page.locator('#featured');
 await expect(featured).toContainText(/fictional/i);
 const cards=featured.locator('article');
 await expect(cards).toHaveCount(3);
 const original=await cards.locator('h3').allTextContents();
 await featured.getByRole('button',{name:'Mobility',exact:true}).click();
 await expect(featured.getByRole('button',{name:'Mobility',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(await cards.locator('h3').allTextContents()).not.toEqual(original);
 const preview=page.locator('#preview');
 await preview.getByRole('button',{name:/cargo-bike/i}).click();
 await expect(preview.getByRole('link',{name:/full report/i})).toHaveAttribute('href','/en/discover/cargo-bike-repair');
 await preview.getByLabel(/Proposed total price/).fill('1500');
 await preview.getByLabel('Offering').selectOption('bundle');
 await expect(preview.locator('output')).toContainText('500');
 await preview.locator('a[href="#report-budget"]').click();
 await expect(page).toHaveURL(/#report-budget$/);
 const faq=page.locator('#faq details').first();
 await faq.locator('summary').press('Enter');
 await expect(faq).toHaveAttribute('open','');
 await expect(page.locator('footer a[href="https://github.com/changwrd/wakaply"]')).toBeVisible();
 const nigeria=page.locator('#world .geo-hit[data-country="NG"]');
 await nigeria.focus();
 await expect(page.locator('#world .geo-readout')).toContainText('Nigeria');
 await nigeria.press('Enter');
 await expect(page).toHaveURL(/\/en\/discover\?country=NG$/);
 await expect(page.getByLabel('Location')).toHaveValue('NG');
 expect(errors).toEqual([]);
});

test('public metadata and crawler resources use the official origin',async({page,request})=>{
 const origin='https://wakaply.vercel.app';
 for(const route of ['/he','/en/discover','/ja/discover/shared-cold-storage','/en/how-it-works','/en/for-businesses','/en/express-a-need']){
  expect((await page.goto(route))?.ok()).toBeTruthy();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',origin+route);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content',origin+route);
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content',`${origin}/og-image.png`);
 }
 const robots=await request.get('/robots.txt');
 expect(robots.ok()).toBeTruthy();
 expect(await robots.text()).toContain(`Sitemap: ${origin}/sitemap.xml`);
 const sitemap=await request.get('/sitemap.xml');
 expect(sitemap.ok()).toBeTruthy();
 const xml=await sitemap.text();
 expect(xml).toContain(`<loc>${origin}/ar/discover</loc>`);
 expect(xml).not.toMatch(/\/workspace|\/account|wakaply-bice/);
 const image=await request.get('/og-image.png');
 expect(image.ok()).toBeTruthy();
 expect(image.headers()['content-type']).toContain('image/png');
});

test('homepage hydrates across nine locales and fits requested widths',async({page})=>{
 const errors=browserErrors(page);
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const locale of ['en','zh','es','fr','ar','he','de','ko','ja']){
  const primary=locale==='en'||locale==='ar'||locale==='he';
  const widths=primary?[1440,1024,768,375,320]:[320];
  await page.setViewportSize({width:widths[0],height:850});
  await page.goto(`/${locale}`);
  await expect(page.locator('html')).toHaveAttribute('lang',locale);
  await expect(page.locator('html')).toHaveAttribute('dir',locale==='ar'||locale==='he'?'rtl':'ltr');
  await expect(page.locator('h1')).toBeVisible();
  const category=page.locator('#featured .home-filter button').nth(1);
  await expect(async()=>{
   await category.press('Enter');
   await expect(category).toHaveAttribute('aria-pressed','true',{timeout:750});
  }).toPass();
  await expect(page.locator('#faq summary')).toHaveCount(9);
  for(const width of widths){
   await page.setViewportSize({width,height:850});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth),`${locale} at ${width}px`).toBeLessThanOrEqual(width);
  }
 }
 expect(errors).toEqual([]);
});
