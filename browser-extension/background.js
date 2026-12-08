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
chrome.runtime.onInstalled.addListener(installMenu);
chrome.runtime.onStartup.addListener(installMenu);
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU) void snap(tab);
});
chrome.action.onClicked.addListener(tab => void snap(tab));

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
