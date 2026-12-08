import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {captureClip, pngDimensions, sourceURL} from '../../browser-companion/core.js';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SNAPSTICK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.SNAPSTICK_CHROMIUM,headless:true});
const fixture=await fs.readFile(new URL('../../browser-companion/tests/fixture.html',import.meta.url),'utf8');
const picker=await fs.readFile(new URL('../../browser-companion/picker.js',import.meta.url),'utf8');
const output=path.resolve('output/playwright');
await fs.mkdir(output,{recursive:true});
try {
 for(const dpr of [1,1.25,2]) {
  const context=await browser.newContext({viewport:{width:1000,height:700},deviceScaleFactor:dpr});
  const page=await context.newPage();
  await page.setContent(fixture);
  await page.locator('img').evaluate(image=>image.decode());
  const client=await context.newCDPSession(page);
  let saved=null, source=null;
  await page.exposeBinding('testTransport',async(_,message)=>{
   if(message.mode==='source') {
    source=sourceURL(message.url);
    return {text:'Fixture source selected'};
   }
   const info=await page.evaluate(()=>new Promise(resolve=>globalThis.testListener({type:'snapstick-measure'},{},resolve)));
   if(info.error) return {error:info.error};
   assert.equal(await page.locator('[data-snapstick-ui]').count(),0,'Picker notice must be removed before screenshot');
   const result=await client.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:true,clip:captureClip(info.rect,info.dpr)});
   saved=pngDimensions(result.data);
   await fs.writeFile(path.join(output,'tall-image-dpr'+dpr+'.png'),Buffer.from(result.data,'base64'));
   return {text:'Fixture captured'};
  });
  await page.evaluate(()=>{
   globalThis.chrome={runtime:{onMessage:{addListener(fn){globalThis.testListener=fn;}},sendMessage:message=>globalThis.testTransport(message)}};
  });
  await page.addScriptTag({content:picker});
  const pick=mode=>page.evaluate(mode=>new Promise(resolve=>globalThis.testListener({type:'snapstick-pick',mode},{},resolve)),mode);
  await pick('source');
  await page.mouse.click(100,200);
  await page.waitForFunction(()=>document.querySelector('[data-snapstick-ui]')?.shadowRoot===null && document.querySelector('[data-snapstick-ui]')!==null);
  await page.waitForTimeout(100);
  const delivered=await page.locator('img').evaluate(image=>image.currentSrc);
  assert.equal(source,delivered,'Original delivered URL must stay unchanged');
  await pick('capture');
  await page.evaluate(()=>scrollTo(0,400));
  await page.mouse.click(100,200);
  await page.waitForFunction(()=>Boolean(document.querySelector('[data-snapstick-ui]')));
  await page.waitForTimeout(100);
  assert.deepEqual(saved,{width:400*dpr,height:1600*dpr});
  await pick('capture');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-snapstick-ui]').count(),0);
  console.log(JSON.stringify({dpr,dimensions:saved,sourceUnchanged:true,escapeCancels:true}));
  await context.close();
 }
} finally {await browser.close();}

