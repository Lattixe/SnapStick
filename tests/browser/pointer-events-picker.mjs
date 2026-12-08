import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.SNAPSTICK_PLAYWRIGHT_MODULE);
const browser=await chromium.launch({executablePath:process.env.SNAPSTICK_CHROMIUM,headless:true});
const svg=color=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"><rect width="100" height="200" fill="'+color+'"/></svg>');
try {
 const page=await browser.newPage({viewport:{width:800,height:700}});
 const portrait=svg('blue'), room=svg('green'), hidden=svg('red');
 await page.setContent('<style>body{margin:0}.scene{position:relative;width:500px;height:600px}.room{position:absolute;width:500px;height:600px}.art{position:absolute;left:100px;top:100px;width:100px;height:200px}.art img{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.hidden{opacity:0}</style><div class="scene"><img class="room" src="'+room+'"><div class="art"><img id="portrait" src="'+portrait+'"><img class="hidden" src="'+hidden+'"></div></div>');
 await page.locator('#portrait').evaluate(image=>image.decode());
 await page.evaluate(()=>{
  window.testRequests=[];window.testMeasures=[];
  window.chrome={runtime:{onMessage:{addListener(fn){window.testListener=fn;}},sendMessage:async message=>{
   testRequests.push(message);
   if(message.mode==='capture') testListener({type:'snapstick-measure'},{},measurement=>testMeasures.push(measurement));
   return {text:'Fixture recorded'};
  }}};
 });
 await page.addScriptTag({content:await fs.readFile(new URL('../../browser-companion/picker.js',import.meta.url),'utf8')});
 const pick=mode=>page.evaluate(mode=>new Promise(resolve=>testListener({type:'snapstick-pick',mode},{},resolve)),mode);
 await pick('source'); await page.mouse.click(150,150);
 await page.waitForFunction(()=>testRequests.length===1);
 const request=await page.evaluate(()=>testRequests[0]);
 assert.equal(request.url,portrait,'Select the painted portrait, not the room or an invisible image');
 await pick('capture'); await page.mouse.click(150,150);
 await page.waitForFunction(()=>testMeasures.length===1);
 const measure=await page.evaluate(()=>testMeasures[0]);
 assert.deepEqual(measure.rect,{x:100,y:100,width:100,height:200});
 console.log('PASS: pointer-events:none portrait selected; invisible layer excluded; capture uses portrait bounds');
}finally {await browser.close();}

