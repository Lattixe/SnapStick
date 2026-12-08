import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {preparePage,restorePage} from '../../browser-extension/capture.js';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SNAPSTICK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.SNAPSTICK_CHROMIUM || undefined,headless:true});
try {
 const page=await browser.newPage({viewport:{width:1200,height:800}});
 await page.setContent(`<!doctype html><style>
 body{margin:0}.space{height:1100px}.reveal{height:220px;background:green;animation:rise linear both;animation-timeline:view();animation-range:entry entry 40%}
 @keyframes rise{from{opacity:0;transform:translateY(18px)}}
 .hidden{opacity:0;height:20px}.fade-out{height:100px;animation:out linear both;animation-timeline:view()}@keyframes out{to{opacity:0}}
 </style><div class="space">TOP</div><div class="reveal" style="color:red">REVEAL ONE</div><div class="space"></div><div class="reveal">REVEAL TWO</div><div class="hidden">INTENTIONALLY HIDDEN</div><div class="fade-out">NOT A REVEAL</div>`);
 const original=await page.locator('.reveal').evaluateAll(xs=>xs.map(x=>x.getAttribute('style')));
 await page.evaluate(preparePage,'reveal');
 const visibility=await page.locator('.reveal').evaluateAll(xs=>xs.map(x=>{const s=getComputedStyle(x);return {opacity:Number(s.opacity),offset:new DOMMatrix(s.transform==='none'?undefined:s.transform).m42};}));
 assert.deepEqual(visibility,[{opacity:1,offset:0},{opacity:1,offset:0}], 'Scroll reveal sections must remain fully visible when capture returns to top');
 assert.equal(await page.locator('.hidden').evaluate(x=>getComputedStyle(x).opacity),'0');
 assert.equal(await page.locator('.fade-out').evaluate(x=>getComputedStyle(x).opacity),'1');
 await page.evaluate(restorePage,'reveal');
 await page.waitForTimeout(100);
 assert.deepEqual(await page.locator('.reveal').evaluateAll(xs=>xs.map(x=>x.getAttribute('style'))),original);
 assert.deepEqual(await page.locator('.reveal').evaluateAll(xs=>xs.map(x=>Number(getComputedStyle(x).opacity))),[0,0]);
 console.log('PASS: scroll reveals visible during capture; original hidden content, inline styles, and scroll animations restored');
} finally {await browser.close();}

