import {sourceURL, captureClip, pngDimensions} from './core.js';
const busy = new Set();
async function status(text) { await chrome.storage.session.set({status: text}); }
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== 'snapstick-selected') return;
  if (!sender.tab?.id || sender.frameId !== 0 || !/^https?:/.test(sender.url || '')) { respond({error: 'Only top-level webpages are supported.'}); return; }
  perform(message, sender.tab).then(respond, error => {
    status(error.message).catch(() => {});
    respond({error: error.message});
  });
  return true;
});
async function perform(message, tab) {
  if (busy.has(tab.id)) throw new Error('A capture is already running in this tab.');
  busy.add(tab.id);
  try {
    if (message.mode === 'source') {
      const url = sourceURL(message.url);
      // Browser download uses the delivered URL; no transformation or guessed variants.
      const id = await chrome.downloads.download({url, saveAs: true});
      await chrome.storage.session.set({['download-' + id]: {mode: 'source'}});
      const text = 'Download started for the delivered image file. Check Chrome Downloads for completion. The site may provide only a preview.';
      await status(text);
      await reconcileDownload(id);
      return {text};
    }
    if (message.mode !== 'capture') throw new Error('Unknown capture mode.');
    const target = {tabId: tab.id};
    let attached = false;
    let result;
    try {
      await chrome.debugger.attach(target, '1.3');
      attached = true;
      // Re-measure only after attaching, because Chrome’s debugger banner can resize the page.
      const info = await chrome.tabs.sendMessage(tab.id, {type: 'snapstick-measure'});
      if (info.error) throw new Error(info.error);
      const clip = captureClip(info.rect, info.dpr);
      result = await chrome.debugger.sendCommand(target, 'Page.captureScreenshot', {
        format: 'png', fromSurface: true, captureBeyondViewport: true, clip
      });
    } finally {
      if (attached) {
        try { await chrome.debugger.detach(target); }
        catch { throw new Error('Could not confirm debugger cleanup. Close this tab or stop debugging in Chrome’s banner before trying again.'); }
      }
    }
    const dimensions = pngDimensions(result.data);
    const filename = `SnapStick/rendered-${dimensions.width}x${dimensions.height}-${Date.now()}.png`;
    const id = await chrome.downloads.download({url: 'data:image/png;base64,' + result.data, filename, saveAs: true});
    await chrome.storage.session.set({['download-' + id]: {mode: 'capture', dimensions}});
    const text = `PNG download started: ${dimensions.width} × ${dimensions.height} pixels. Rendered page region, not original-file resolution. Check Chrome Downloads for completion.`;
    await status(text);
    await reconcileDownload(id);
    return {text};

  } finally { busy.delete(tab.id); }
}
async function updateDownload(delta) {
  if (!delta.state || !['complete', 'interrupted'].includes(delta.state.current)) return;
  const key = 'download-' + delta.id;
  const tracked = (await chrome.storage.session.get(key))[key];
  if (!tracked) return;
  await status(delta.state.current === 'complete'
    ? `Saved ${tracked.mode === 'source' ? 'delivered image file (not re-encoded)' : `rendered PNG (${tracked.dimensions.width} × ${tracked.dimensions.height} pixels)`}.`
    : `Download did not complete: ${delta.error?.current || 'cancelled or blocked'}. Check Chrome Downloads. No restrictions were bypassed.`);
  await chrome.storage.session.remove(key);
}
chrome.downloads.onChanged.addListener(delta => updateDownload(delta).catch(() => {}));
async function reconcileDownload(id) {
  // Tiny/data downloads can finish before their tracking record is registered.
  try {
    const [item] = await chrome.downloads.search({id});
    if (item) await updateDownload({id, state: {current: item.state}, error: {current: item.error}});
  } catch { /* Chrome Downloads remains the authoritative status. */ }
}
