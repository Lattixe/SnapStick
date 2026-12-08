import test from "node:test";
import assert from "node:assert/strict";
import {captureClip} from "../browser-extension/capture.js";

test("full-page clip uses CSS pixels and rejects unsafe sizes", () => {
  assert.deepEqual(captureClip({cssContentSize: {width: 1200.3, height: 6200.2}}),
    {x: 0, y: 0, width: 1201, height: 6201, scale: 1});
  for (const size of [{width: 0, height: 10}, {width: 2000, height: 50001}, {width: 20000, height: 20000}]) {
    assert.throws(() => captureClip({cssContentSize: size}));
  }
});

test("capture restores page and detaches on success, failure, and native fallback", async () => {
  const calls = [];
  let failCapture = false;
  let failNative = false;
  const listener = {addListener() {}};
  globalThis.chrome = {
    runtime: {onInstalled: listener, onStartup: listener,
      sendNativeMessage: async () => {calls.push("native"); if(failNative) throw Error("offline"); return {ok: true};}},
    contextMenus: {onClicked: listener},
    action: {onClicked: listener, setBadgeText: async () => {}, setTitle: async () => {}},
    notifications: {create: async () => calls.push("notify")},
    downloads: {download: async () => calls.push("download")},
    scripting: {executeScript: async ({func}) => {calls.push(func.name); return [{result: {url: "https://example.com"}}];}},
    debugger: {
      attach: async () => calls.push("attach"), detach: async () => calls.push("detach"),
      sendCommand: async (_, method) => {
        if (method === "Page.getLayoutMetrics") return {cssContentSize: {width: 1200, height: 6000}};
        calls.push("capture");
        if (failCapture) throw Error("tab closed");
        return {data: "png"};
      }
    }
  };
  const {snap} = await import("../browser-extension/background.js");
  await snap({id: 1, url: "https://example.com"});
  assert.deepEqual(calls, ["attach", "preparePage", "capture", "restorePage", "detach", "native"]);
  calls.length = 0;
  failCapture = true;
  await snap({id: 1, url: "https://example.com"});
  assert.deepEqual(calls, ["attach", "preparePage", "capture", "restorePage", "detach", "notify"]);
  calls.length = 0;
  failCapture = false;
  failNative = true;
  await snap({id: 1, url: "https://example.com"});
  assert.deepEqual(calls, ["attach", "preparePage", "capture", "restorePage", "detach", "native", "download", "notify"]);
  calls.length = 0;
  await snap({id: 1, url: "brave://extensions"});
  assert.deepEqual(calls, ["notify"]);
});
