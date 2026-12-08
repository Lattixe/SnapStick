import {preparePage, restorePage, captureClip} from "./capture.js";

const MENU = "snapstick-full-page";
const HOST = "com.snapstick.capture";
let busy = false;
let menuInstallation = null;

function installMenu() {
  // Lifecycle events can overlap while removeAll is awaiting Chrome. Keep the
  // entire rebuild, including create's callback, within one shared operation.
  if (menuInstallation) return menuInstallation;
  menuInstallation = (async () => {
    await new Promise((resolve, reject) => {
      // Callback support also covers Chromium versions before Promise support.
      chrome.contextMenus.removeAll(() => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve();
      });
    });
    await new Promise((resolve, reject) => {
      chrome.contextMenus.create({
        id: MENU, title: "SnapStick - Snap full webpage", contexts: ["all"],
        documentUrlPatterns: ["http://*/*", "https://*/*"]
      }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve();
      });
    });
  })().catch(error => {
    console.error("SnapStick menu setup failed:", error.message);
  }).finally(() => {
    menuInstallation = null;
  });
  return menuInstallation;
}
let hostPort = null;
const arming = new Set();

function connectHost() {
  if (hostPort || typeof chrome.runtime.connectNative !== "function") return;
  try {
    hostPort = chrome.runtime.connectNative(HOST);
  } catch {
    hostPort = null;
    return;
  }
  hostPort.onMessage.addListener(message => {
    if (message?.type === "start-media-grab") void startMediaGrab();
  });
  hostPort.onDisconnect.addListener(() => { hostPort = null; });
  try { hostPort.postMessage({type: "listen"}); }
  catch { hostPort = null; }
}

function onLifecycle() {
  connectHost();
  return installMenu();
}
chrome.runtime.onInstalled.addListener(onLifecycle);
chrome.runtime.onStartup.addListener(onLifecycle);
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU) void snap(tab);
});
chrome.action.onClicked.addListener(tab => void snap(tab));
if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener(command => {
    if (command === "media-grab") void startMediaGrab();
  });
}
if (chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "snapstick-media-save") return;
    saveMedia(message, sender).then(respond, error => respond({ok: false, error: error.message}));
    return true;
  });
}
if (chrome.alarms?.create) {
  chrome.alarms.create("snapstick-host", {periodInMinutes: 1});
  chrome.alarms.onAlarm.addListener(() => connectHost());
}
connectHost();

async function notify(message) {
  await chrome.notifications.create({type: "basic", iconUrl: "icon.png", title: "SnapStick", message});
}

export async function snap(tab) {
  if (busy) return;
  if (!tab?.id || !/^https?:\/\//i.test(tab.url || "")) {
    await notify("Open a regular webpage first. Browser settings and protected pages cannot be captured.");
    return;
  }
  busy = true;
  const target = {tabId: tab.id};
  const token = crypto.randomUUID();
  let attached = false;
  let prepared = false;
  let data;
  try {
    await chrome.action.setBadgeText({text: "…", tabId: tab.id});
    try {
      await chrome.debugger.attach(target, "1.3");
      attached = true;
      prepared = true;
      const results = await chrome.scripting.executeScript({target, func: preparePage, args: [token]});
      if (!results[0]?.result?.url) throw new Error("The page could not be prepared for capture.");
      const metrics = await chrome.debugger.sendCommand(target, "Page.getLayoutMetrics");
      const screenshot = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {
        format: "png", fromSurface: true, captureBeyondViewport: true,
        clip: captureClip(metrics)
      });
      data = screenshot.data;
      if (!data || data.length > 60 * 1024 * 1024) throw new Error("The captured image is too large to transfer.");
    } finally {
      if (prepared) await chrome.scripting.executeScript({target, func: restorePage, args: [token]}).catch(() => {});
      if (attached) await chrome.debugger.detach(target).catch(() => {});
    }
    try {
      const result = await chrome.runtime.sendNativeMessage(HOST, {type: "capture", png: data});
      if (!result?.ok) throw new Error(result?.error || "SnapStick did not accept the image.");
      await chrome.action.setBadgeText({text: "✓", tabId: tab.id});
      await chrome.action.setTitle({title: "Snapped! Full image copied to clipboard and added to SnapStick.", tabId: tab.id});
    } catch (error) {
      // Keep the capture usable even when the desktop bridge has not been installed.
      const filename = `SnapStick/snapstick-web-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
      await chrome.downloads.download({url: "data:image/png;base64," + data, filename, saveAs: false});
      await chrome.action.setBadgeText({text: "PNG", tabId: tab.id});
      await notify(`PNG saved in Downloads/SnapStick. Desktop handoff failed: ${error.message}. Run the SnapStick browser installer or restart SnapStick.`);
    }
  } catch (error) {
    await chrome.action.setBadgeText({text: "!", tabId: tab.id}).catch(() => {});
    await notify(`Could not snap this page: ${error.message}. If Developer Tools is open, close it and retry.`).catch(() => {});
  } finally {
    busy = false;
  }
}

async function startMediaGrab() {
  if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return;
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
    await notify("Open a regular webpage in Chrome or Brave, then press Shift+Alt+- or Alt+Shift+0.");
    return;
  }
  if (arming.has(tab.id)) return;
  arming.add(tab.id);
  try {
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      files: ["media_logic.js", "media_session.js"]
    });
    await chrome.tabs.sendMessage(tab.id, {type: "snapstick-media-arm"});
  } catch (error) {
    await notify(`Could not start the media grab: ${error.message}`);
  } finally {
    setTimeout(() => arming.delete(tab.id), 800);
  }
}

async function captureTabPng(tab) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {format: "png"});
    return dataUrl.split(",", 2)[1] || "";
  } catch {
    const target = {tabId: tab.id};
    let attached = false;
    try {
      await chrome.debugger.attach(target, "1.3");
      attached = true;
      const shot = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {format: "png", fromSurface: true});
      return shot.data || "";
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => {});
    }
  }
}

async function saveMedia(message, sender) {
  const tab = sender?.tab;
  if (!tab?.id || sender.frameId !== 0 || !/^https?:/i.test(tab.url || "")) {
    throw new Error("Only a top-level webpage can save a grab.");
  }
  const items = Array.isArray(message.items) ? message.items.slice(0, 40) : [];
  if (!items.length) throw new Error("No media was selected.");
  let screenshotPng = "";
  try { screenshotPng = await captureTabPng(tab); }
  catch { screenshotPng = ""; }
  const payload = {
    type: "swipe",
    pageUrl: String(message.pageUrl || tab.url || "").slice(0, 2000),
    title: String(message.title || tab.title || "").slice(0, 300),
    note: String(message.note || "").slice(0, 200),
    dpr: Number(message.dpr) || 1,
    innerWidth: Number(message.innerWidth) || 0,
    screenshotPng,
    items
  };
  try {
    const result = await chrome.runtime.sendNativeMessage(HOST, payload);
    if (!result?.ok) throw new Error(result?.error || "SnapStick did not accept the grab.");
    const failed = Array.isArray(result.errors) ? result.errors.length : 0;
    const text = `Saved ${result.count || items.length} to ${result.folder || "the SnapStick swipe file"}.`
      + (failed ? ` ${failed} original file(s) kept a screenshot or manifest URL instead.` : "");
    await notify(text);
    return {ok: true, text, folder: result.folder};
  } catch (error) {
    if (screenshotPng && chrome.downloads?.download) {
      const filename = `SnapStick Swipe/fallback-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
      await chrome.downloads.download({url: "data:image/png;base64," + screenshotPng, filename, saveAs: false}).catch(() => {});
    }
    const text = `Swipe file was not saved (${error.message}). If a fallback PNG was written, it is in Downloads/SnapStick Swipe. Run python scripts/install_browser.py and restart SnapStick.`;
    await notify(text);
    return {ok: false, error: text};
  }
}
