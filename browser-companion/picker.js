(() => {
  if (globalThis.__snapstickPicker) return;
  globalThis.__snapstickPicker = true;
  let selected = null, mode = null, panel = null, picking = false, inFlight = false;
  const stop = () => {
    picking = false;
    document.removeEventListener('click', click, true);
    document.removeEventListener('keydown', key, true);
    panel?.remove(); panel = null;
  };
  function notice(text, dismiss = false) {
    panel?.remove();
    panel = document.createElement('div');
    panel.setAttribute('data-snapstick-ui', '');
    const root = panel.attachShadow({mode: 'closed'});
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;top:12px;left:12px;z-index:2147483647;max-width:420px;padding:14px 18px;background:#17202b;color:white;font:14px/1.5 system-ui;border-radius:10px;box-shadow:0 3px 20px #0005';
    box.textContent = text;
    if (dismiss) {
      const close = document.createElement('button');
      close.textContent = 'Dismiss'; close.style.cssText = 'margin-left:12px;cursor:pointer';
      close.onclick = stop; box.append(close);
    }
    root.append(box); document.documentElement.append(panel);
  }
  function key(event) { if (event.key === 'Escape') { event.preventDefault(); stop(); selected = null; } }
  function paintedChildImage(el, x, y) {
    // Presentation layers often disable pointer events on the actual photo.
    // Hit testing then returns its container or a room image behind it.
    for (const image of Array.from(el.querySelectorAll('img')).reverse()) {
      if (!image.currentSrc || !image.complete || !image.naturalWidth || getComputedStyle(image).pointerEvents !== 'none') continue;
      const rect = image.getBoundingClientRect();
      if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) continue;
      let visible = true;
      for (let node = image; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) { visible = false; break; }
        if (node !== image) {
          const bounds = node.getBoundingClientRect();
          if ((style.overflowX !== 'visible' && (x < bounds.left || x >= bounds.right)) ||
              (style.overflowY !== 'visible' && (y < bounds.top || y >= bounds.bottom))) { visible = false; break; }
        }
      }
      if (visible) return {el: image, url: image.currentSrc};
    }
    return null;
  }
  function findImage(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el instanceof HTMLImageElement && el.currentSrc && el.complete && el.naturalWidth) return {el, url: el.currentSrc};
      if (el instanceof HTMLCanvasElement && mode === 'capture') return {el, url: null};
      const child = paintedChildImage(el, x, y);
      if (child) return child;
      const background = getComputedStyle(el).backgroundImage;
      // Only one exact CSS URL. No srcset guesses, endpoint rewrites, or hidden asset discovery.
      const match = /^url\(["']?(.*?)["']?\)$/.exec(background);
      if (match) return {el, url: new URL(match[1], location.href).href};
    }
    return null;
  }
  async function click(event) {
    if (!picking || !event.isTrusted || event.composedPath().includes(panel)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const found = findImage(event.clientX, event.clientY);
    if (!found) { notice('No loaded image at this point. Click the image itself; Escape cancels. Iframes and videos are not supported.'); return; }
    inFlight = true;
    selected = found.el;
    const chosenMode = mode;
    stop();
    try {
      // Give removal of our panel time to paint before any screenshot.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const result = await chrome.runtime.sendMessage({type: 'snapstick-selected', mode: chosenMode, url: found.url});
      notice(result.error || result.text, true);
    } catch (error) { notice(error.message, true); }
    finally { selected = null; inFlight = false; }
  }
  function measure() {
    if (!selected?.isConnected) throw new Error('The image changed or was removed. Select it again.');
    const rect = selected.getBoundingClientRect();
    for (let el = selected; el && el !== document.documentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' || style.position === 'sticky') throw new Error('Fixed/sticky images are not supported for full-element capture. Save the delivered file instead.');
      if (style.transform !== 'none' || style.clipPath !== 'none' || (style.maskImage && style.maskImage !== 'none')) throw new Error('Transformed or masked images cannot be captured as a complete rectangle. Save the delivered file instead.');
      if (el !== selected && el !== document.body) {
        const bounds = el.getBoundingClientRect();
        if ((style.overflowX !== 'visible' && (rect.left < bounds.left || rect.right > bounds.right)) ||
            (style.overflowY !== 'visible' && (rect.top < bounds.top || rect.bottom > bounds.bottom))) {
          throw new Error('The image is clipped by a scrolling/container frame. Save the delivered file instead; SnapStick will not call a partial crop complete.');
        }
      }
    }
    return {rect: {x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height}, dpr: devicePixelRatio};
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'snapstick-pick') {
      if (inFlight) { respond({error: 'A capture or Save As dialog is still active. Finish it before selecting another image.'}); return; }
      stop(); selected = null; mode = message.mode; picking = true;
      notice(`SnapStick: click a photo to ${mode === 'source' ? 'save its delivered file' : 'capture its full rendered rectangle'}. Escape cancels.`);
      document.addEventListener('click', click, true);
      document.addEventListener('keydown', key, true);
      respond({ok: true});
    } else if (message.type === 'snapstick-measure') {
      try { respond(measure()); } catch (error) { respond({error: error.message}); }
    }
  });
})();
