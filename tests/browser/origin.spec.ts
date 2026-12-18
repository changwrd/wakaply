import {createServer} from 'node:http';
import {once} from 'node:events';
import {test,expect,type Page} from '@playwright/test';

const path='/api/wakaply/csrf-probe'; // No mutation exists at this path.
function nextPost(page:Page,origin:string){
 return page.waitForResponse(response=>response.url()===`${origin}${path}`&&response.request().method()==='POST');
}
async function appendForm(page:Page,action:string){
 await page.evaluate(action=>{
  const form=document.createElement('form');form.method='post';form.action=action;
  const button=document.createElement('button');button.textContent='Origin probe';form.append(button);document.body.append(form);
 },action);
}

test('native same-origin submissions preserve Origin without leaking the page query',async({page,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 for(const route of ['/en/account/signup','/en/workspace/business']){
  // A fresh document avoids racing the previous POST redirect or Chromium error document.
  const probe=await page.context().newPage();
  try{
   const response=await probe.goto(`${route}?privacy_probe=not-a-real-token`,{waitUntil:'domcontentloaded'});
   expect(response?.headers()['referrer-policy']).toBe('strict-origin');
   await expect(probe.locator('main h1')).toBeVisible();
   await expect(probe.locator('meta[name="referrer"]')).toHaveCount(0);
   await appendForm(probe,`${origin}${path}`);
   const pending=nextPost(probe,origin);
   await probe.getByRole('button',{name:'Origin probe'}).click();
   const reply=await pending;
   const request=await reply.request().allHeaders();
   expect(request.origin).toBe(origin);
   expect(request.referer).toBe(`${origin}/`);
   // An opted-in test server has WAKAPLY_ORIGIN set; it must pass the gate even with no session.
   if(process.env.PLAYWRIGHT_TEST_AUTH==='on')expect(reply.status()).toBe(303);
  }finally{await probe.close();}
 }
});

test('opaque browser origins and absent Origin headers cannot pass the mutation gate',async({page,request,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 await page.goto('/en/account/signup',{waitUntil:'domcontentloaded'});
 await page.evaluate(url=>{
  const frame=document.createElement('iframe');frame.title='Opaque form';frame.setAttribute('sandbox','allow-forms');
  frame.srcdoc=`<form action="${url}" method="post"><button>Opaque submit</button></form>`;
  document.body.append(frame);
 },`${origin}${path}`);
 const pending=nextPost(page,origin);
 await page.frameLocator('iframe[title="Opaque form"]').getByRole('button',{name:'Opaque submit'}).click();
 const reply=await pending;
 expect((await reply.request().allHeaders()).origin).toBe('null');
 expect(reply.status()).toBe(403);
 const missing=await request.post(path,{form:{locale:'en'},maxRedirects:0});
 expect(missing.status()).toBe(403);
});

test('a native cross-origin form is rejected',async({page,baseURL})=>{
 const origin=new URL(baseURL!).origin;
 const fixture=createServer((_req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'strict-origin'});
  res.end(`<form action="${origin}${path}" method="post"><button>Cross-origin submit</button></form>`);
 });
 fixture.listen(0,'127.0.0.1');
 try{
  await once(fixture,'listening');
  const address=fixture.address();
  if(!address||typeof address==='string')throw Error('Loopback fixture unavailable');
  const other=`http://127.0.0.1:${address.port}`;
  await page.goto(other,{waitUntil:'domcontentloaded'});
  const pending=nextPost(page,origin);
  await page.getByRole('button',{name:'Cross-origin submit'}).click();
  const reply=await pending;
  expect((await reply.request().allHeaders()).origin).toBe(other);
  expect(reply.status()).toBe(403);
 }finally{
  fixture.close();fixture.closeAllConnections();
 }
});