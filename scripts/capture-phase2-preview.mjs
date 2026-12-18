import assert from 'node:assert/strict';
import {access,copyFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

// Preview only: no authenticated or remote data, no server startup, no persistent browser profile.
const origin='http://localhost:3001';
const output='test-results/phase2-closeout';
const carryForward=process.argv.includes('--reuse-desktop');
const surfaces=[
 ['registration','/en/account/signup','unconfigured'],
 ['sign-in','/en/account/signin','unconfigured'],
 ['personal-workspace','/en/workspace','unconfigured'],
 ['business-workspace','/en/workspace/business','unconfigured'],
 ['missed-sales','/en/for-businesses','device-only'],
 ['request-management','/en/express-a-need','device-only'],
 ['admin-moderation','/en/workspace/admin','unconfigured'],
];
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const summary={browser:browser.version(),captured:0,reused:0,checks:[]};
try{
 for(const [device,width,height] of [['desktop',1440,940],['mobile',375,850]]){
  const context=await browser.newContext({baseURL:origin,viewport:{width,height},reducedMotion:'reduce'});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  for(const [label,path,state] of surfaces){
   const response=await page.goto(path);
   assert.equal(response?.status(),200,path);
   await page.locator('main h1').waitFor({state:'visible'});
   if(state==='unconfigured'){
    await page.getByText('Accounts and persistent workspaces are not configured on this instance.',{exact:false}).waitFor();
    if(label==='registration'||label==='sign-in')assert.equal(await page.getByLabel('Email address').isDisabled(),true);
    if(label==='admin-moderation')assert.equal(await page.getByRole('heading',{name:'Moderation queue'}).count(),0);
   }
   if(label==='missed-sales'){
    const title='Demo: reusable water bottle';
    await page.getByLabel('Requested product or service').fill(title);
    await page.getByLabel('Reason unavailable').fill('The requested size was out of stock.');
    await page.getByLabel('City or approximate location').fill('Nairobi');
    await page.getByRole('button',{name:'Save on this device'}).click();
    await page.getByRole('heading',{name:title}).waitFor();
    await page.reload();
    await page.getByRole('heading',{name:title}).waitFor();
   }
   if(label==='request-management'){
    const title='Demo: a lockable bicycle shelter';
    await page.getByLabel('Describe what you need').fill(title);
    await page.getByLabel('Country').selectOption('GB');
    await page.getByLabel('City or approximate location').fill('London');
    await page.getByRole('button',{name:'Continue'}).click();
    assert.equal(await page.getByLabel('Sharing preference').inputValue(),'private');
    await page.getByRole('button',{name:'Continue'}).click();
    await page.getByRole('button',{name:'Save on this device'}).click();
    await page.getByRole('heading',{name:'Saved on this device'}).waitFor();
    await page.reload();
    await page.getByText('Requests on this device',{exact:true}).click();
    await page.getByRole('heading',{name:title}).waitFor();
    await page.getByRole('button',{name:`Delete: ${title}`}).waitFor();
   }
   await page.evaluate(()=>{
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    window.scrollTo(0,0);
   });
   await page.waitForFunction(()=>window.scrollY===0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width,`${path}: ${device} overflow`);
   assert.deepEqual(errors,[],`${path}: ${device} browser errors`);
   const target=`${output}/${label}-${device}-${state}.png`;
   const previous=`test-results/phase2/${label}-unconfigured.png`;
   const reuse=carryForward&&device==='desktop'&&['registration','sign-in','personal-workspace'].includes(label)&&await access(previous).then(()=>true,()=>false);
   if(reuse){await copyFile(previous,target);summary.reused++;}
   else{await page.screenshot({path:target,fullPage:true,caret:'initial',animations:'disabled'});summary.captured++;}
   summary.checks.push({label,device,path,state});
  }
  await page.goto('/en/discover');
  assert.equal(await page.getByText('Demo: a lockable bicycle shelter',{exact:true}).count(),0);
  assert.equal(await page.getByText('Demo: reusable water bottle',{exact:true}).count(),0);
  assert.deepEqual(errors,[],`${device} browser errors`);
  await context.close();
 }
 const request=await browser.newContext({baseURL:origin});
 assert.equal((await request.request.post('/api/wakaply/org-create',{headers:{Origin:'http://localhost:3000'},form:{locale:'en',name:'Cross-origin check'}})).status(),403);
 assert.equal((await request.request.get('/api/wakaply/org-create')).status(),405);
 await request.close();
 console.log(JSON.stringify(summary));
}finally{await browser.close();}