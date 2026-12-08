import test from 'node:test';
import assert from 'node:assert/strict';

let installed, startup;
let menus = new Map(), creations = 0, removals = 0, failCreate = null;
let lastError, consumed = false, unchecked = [], reported = [];
let delayRemoval = false, finishRemoval = null;
const originalConsoleError = console.error;
const runtime = {
  onInstalled: {addListener(fn) {installed = fn;}},
  onStartup: {addListener(fn) {startup = fn;}}
};
Object.defineProperty(runtime, 'lastError', {
  get() {if (lastError) consumed = true; return lastError;}
});
const noopListener = {addListener() {}};
globalThis.chrome = {
  runtime,
  contextMenus: {
    removeAll(callback) {
      removals++;
      const complete = () => {menus.clear(); if (callback) callback();};
      if (delayRemoval) finishRemoval = complete;
      else queueMicrotask(complete);
      // Callback-only Chromium versions do not return a Promise here.
    },
    create(options, callback) {
      creations++;
      queueMicrotask(() => {
        const error = failCreate || (menus.has(options.id) ? 'Cannot create item with duplicate id ' + options.id : null);
        if (error) {lastError = {message: error}; consumed = false;}
        else menus.set(options.id, options);
        if (callback) callback();
        if (error && !consumed) unchecked.push(error);
        lastError = undefined;
      });
      return options.id;
    },
    onClicked: noopListener
  },
  action: {onClicked: noopListener}
};
console.error = (...args) => reported.push(args.join(' '));
await import('../browser-extension/background.js');
test.beforeEach(() => {
  menus = new Map(); creations = removals = 0; failCreate = null;
  lastError = undefined; unchecked = []; reported = [];
  delayRemoval = false; finishRemoval = null;
});
test.after(() => {console.error = originalConsoleError;});

test('overlapping installation and startup create one working full-page menu', async () => {
  await Promise.all([installed(), startup()]);
  assert.equal(creations, 1, 'Concurrent lifecycle events must share one menu installation');
  assert.equal(removals, 1);
  assert.deepEqual([...menus.keys()], ['snapstick-full-page']);
  assert.equal(menus.get('snapstick-full-page').title, 'SnapStick - Snap full webpage');
  assert.deepEqual(menus.get('snapstick-full-page').documentUrlPatterns, ['http://*/*', 'https://*/*']);
  assert.deepEqual(unchecked, []);
  assert.deepEqual(reported, []);
});

test('later startup rebuilds the same menu after the first installation completes', async () => {
  await installed();
  await startup();
  assert.equal(creations, 2);
  assert.equal(menus.size, 1);
  assert.deepEqual(unchecked, []);
});

test('wait for asynchronous menu removal on callback-only Chromium versions', async () => {
  delayRemoval = true;
  const installing = installed();
  await Promise.resolve();
  assert.equal(creations, 0, 'Creation must wait until Chrome confirms menu removal');
  finishRemoval();
  await installing;
  assert.equal(creations, 1);
  assert.equal(menus.size, 1);
});

test('creation failure is consumed and reported, and a subsequent event can retry', async () => {
  failCreate = 'Menu creation unavailable';
  await installed();
  assert.deepEqual(unchecked, [], 'The Chrome callback error must be checked');
  assert.ok(reported.some(message => message.includes('Menu creation unavailable')));
  failCreate = null;
  await startup();
  assert.equal(menus.size, 1);
  assert.equal(creations, 2);
  assert.deepEqual(unchecked, []);
});

