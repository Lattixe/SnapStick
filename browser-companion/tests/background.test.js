import test from 'node:test';
import assert from 'node:assert/strict';
let listener, changed, calls, data, fail, attached, png, terminal;
const bytes = Buffer.alloc(24); bytes.set([137,80,78,71,13,10,26,10]); bytes.writeUInt32BE(600,16); bytes.writeUInt32BE(1800,20); png = bytes.toString('base64');
globalThis.chrome = {
  runtime: {onMessage: {addListener(fn) {listener=fn;}}},
  storage: {session: {
    async set(values) {Object.assign(data,values);}, async get(key) {return {[key]: data[key]};}, async remove(key) {delete data[key];}
  }},
  downloads: {async search() {return terminal ? [{id:7,state:terminal}] : [];}, async download(options) {calls.push(['download',options]); if(fail==='download') throw Error('download failed'); return 7;}, onChanged: {addListener(fn){changed=fn;}}},
  tabs: {async sendMessage(id,msg) {calls.push(['measure',id,msg]); if(fail==='measure') return {error:'clipped'}; return {rect:{x:5,y:50,width:600,height:1800},dpr:1};}},
  debugger: {
    async attach() {calls.push(['attach']); if(fail==='attach') throw Error('already attached'); attached=true;},
    async detach() {calls.push(['detach']); if(fail==='detach') throw Error('detach failed'); attached=false;},
    async sendCommand(target,method,params) {calls.push(['capture',target,method,params]); if(fail==='capture') throw Error('capture blocked'); return {data:png};}
  }
};
await import('../background.js');
const sender={tab:{id:1},frameId:0,url:'https://example.com/photo'};
function run(mode='capture', extra={}, who=sender) {return new Promise(resolve=>listener({type:'snapstick-selected',mode,url:'https://cdn.example/image.jpg',...extra},who,resolve));}
test.beforeEach(()=>{calls=[];data={};fail=null;attached=false;terminal=null;});
test('source downloads exact URL without debugger and requests Save As', async()=>{
  const result=await run('source'); assert.ok(result.text.includes('started'));
  assert.deepEqual(calls,[['download',{url:'https://cdn.example/image.jpg',saveAs:true}]]);
});
test('capture remeasures after attach, captures beyond viewport, always detaches',async()=>{
  const result=await run(); assert.ok(result.text.includes('600 × 1800'));
  assert.deepEqual(calls.map(x=>x[0]),['attach','measure','capture','detach','download']);
  assert.equal(calls[2][3].captureBeyondViewport,true); assert.equal(calls[2][3].clip.scale,1); assert.equal(attached,false);
});
for(const point of ['measure','capture','download']) test(`detach on ${point} failure`,async()=>{
  fail=point; const result=await run(); assert.ok(result.error); assert.ok(calls.some(x=>x[0]==='detach')); assert.equal(attached,false);
});
test('do not detach another debugger when attach is denied',async()=>{
  fail='attach'; assert.ok((await run()).error); assert.deepEqual(calls,[['attach']]);
});
test('reject frames and system pages',async()=>{
  assert.ok((await run('capture',{}, {...sender,frameId:2})).error);
  assert.ok((await run('capture',{}, {...sender,url:'chrome://settings'})).error); assert.equal(calls.length,0);
});
test('reject unsupported URLs without downloading',async()=>{assert.ok((await run('source',{url:'javascript:alert(1)'})).error);assert.equal(calls.length,0);});
test('download completion and cancellation are distinct',async()=>{
  await run(); await changed({id:7,state:{current:'complete'}}); assert.match(data.status,/Saved rendered PNG/);
  await run('source'); await changed({id:7,state:{current:'interrupted'},error:{current:'USER_CANCELED'}}); assert.match(data.status,/USER_CANCELED/);
});

test('surface cleanup failure instead of claiming success',async()=>{fail='detach';const result=await run();assert.match(result.error,/cleanup/);assert.ok(!calls.some(x=>x[0]==='download'));});

test('reconcile downloads completed before tracking was registered',async()=>{terminal='complete';await run('source');assert.match(data.status,/Saved delivered/);});
