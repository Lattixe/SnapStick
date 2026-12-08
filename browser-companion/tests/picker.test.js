import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
test('picker blocks reentry until the selected operation finishes; Escape cancels idle pick', async()=>{
  let listener, finish; const handlers={};
  const node=()=>({style:{},setAttribute(){},attachShadow(){return {append(){}};},append(){},remove(){}});
  class Img {constructor(){this.currentSrc='https://example.com/a.png';this.complete=true;this.naturalWidth=10;}}
  const document={createElement:node,documentElement:{append(){}},elementsFromPoint:()=>[new Img()],addEventListener:(k,f)=>handlers[k]=f,removeEventListener:k=>delete handlers[k]};
  const context={document,HTMLImageElement:Img,HTMLCanvasElement:class {},requestAnimationFrame:f=>f(),chrome:{runtime:{onMessage:{addListener:f=>listener=f},sendMessage:()=>new Promise(resolve=>finish=resolve)}}};
  vm.runInNewContext(fs.readFileSync(new URL('../picker.js',import.meta.url),'utf8'),context);
  function pick(){let response;listener({type:'snapstick-pick',mode:'source'},{},x=>response=x);return response;}
  assert.equal(pick().ok,true);
  const pending=handlers.click({isTrusted:true,composedPath:()=>[],preventDefault(){},stopImmediatePropagation(){},clientX:20,clientY:20});
  await Promise.resolve();
  assert.match(pick().error,/still active/);
  finish({text:'Started'}); await pending;
  assert.equal(pick().ok,true);
  handlers.keydown({key:'Escape',preventDefault(){}});
  assert.equal(handlers.click,undefined);
});
