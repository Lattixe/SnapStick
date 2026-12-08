import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceURL, captureClip, pngDimensions} from '../core.js';
test('delivered URL stays byte-for-byte identical, including signatures', () => {
  const value = 'https://cdn.example/a.webp?width=1200&sig=a%2Bb';
  assert.equal(sourceURL(value), value);
});
test('reject dangerous protocols and embedded credentials', () => {
  for (const value of ['javascript:alert(1)', 'file:///tmp/a', 'https://me:secret@example.com/a', 'data:text/html,hello']) assert.throws(() => sourceURL(value));
});
test('allow delivered data images and page blob URLs', () => {
  assert.equal(sourceURL('data:image/png;base64,eA=='), 'data:image/png;base64,eA==');
  assert.equal(sourceURL('blob:https://example.com/id'), 'blob:https://example.com/id');
});
test('preserve fractional CSS coordinates, no downsampling', () => {
  const rect = {x: 10.5, y: 1000.25, width: 600, height: 1800};
  assert.deepEqual(captureClip(rect, 2), {...rect, scale: 2});
});
test('limit dimensions, area, malformed/negative clip', () => {
  for (const rect of [{x: -1,y:0,width:1,height:1}, {x:0,y:0,width:0,height:1}, {x:0,y:0,width:9000,height:9000}, {x:0,y:0,width:Infinity,height:1}]) assert.throws(() => captureClip(rect));
  assert.throws(() => captureClip({x:0,y:0,width:9000,height:1}, 2));
});
test('read actual PNG dimensions rather than infer DPR', () => {
  const bytes = Buffer.alloc(24); bytes.set([137,80,78,71,13,10,26,10]); bytes.writeUInt32BE(1234,16); bytes.writeUInt32BE(4321,20);
  assert.deepEqual(pngDimensions(bytes.toString('base64')), {width:1234,height:4321});
  assert.throws(() => pngDimensions('eA=='));
});
