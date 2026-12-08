const status = document.querySelector('#status');
chrome.storage.session.get('status').then(s => { status.textContent = s.status || ''; });
for (const mode of ['source', 'capture']) {
  document.getElementById(mode).onclick = async () => {
    try {
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('Open an ordinary HTTP(S) webpage first. Browser/system pages are not supported.');
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['picker.js']});
      const result = await chrome.tabs.sendMessage(tab.id, {type: 'snapstick-pick', mode});
      if (result.error) throw new Error(result.error);
      window.close();
    } catch (error) { status.textContent = error.message; }
  };
}
