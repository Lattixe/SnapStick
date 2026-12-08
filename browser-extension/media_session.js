(() => {
  if (globalThis.__snapstickMediaSession) return;
  globalThis.__snapstickMediaSession = true;
  const M = globalThis.SnapStickMedia;
  if (!M) return;

  let alive = null;

  function plainRect(el) {
    const rect = M.rectOf(el);
    return {x: rect.x, y: rect.y, width: rect.width, height: rect.height};
  }

  function stackAt(x, y, doc = document) {
    let list = [];
    try { list = doc.elementsFromPoint(x, y) || []; }
    catch { list = []; }
    const out = [];
    for (const el of list) {
      out.push(el);
      if (el.shadowRoot && typeof el.shadowRoot.elementsFromPoint === "function") {
        try { out.push(...el.shadowRoot.elementsFromPoint(x, y)); }
        catch { /* closed or cross-origin shadow roots stay opaque */ }
      }
      if (el.tagName === "IFRAME") {
        try {
          const frame = el.getBoundingClientRect();
          if (el.contentDocument) out.push(...stackAt(x - frame.left, y - frame.top, el.contentDocument));
        } catch { /* cross-origin frames are not readable */ }
      }
    }
    return out;
  }

  function walk(root, visit) {
    const nodes = root && typeof root.querySelectorAll === "function" ? root.querySelectorAll("*") : [];
    for (const el of nodes) {
      visit(el);
      if (el.shadowRoot) walk(el.shadowRoot, visit);
      if (el.tagName === "IFRAME") {
        try { if (el.contentDocument) walk(el.contentDocument, visit); }
        catch { /* cross-origin */ }
      }
    }
  }

  function allElements() {
    const list = [];
    walk(document, el => list.push(el));
    return list;
  }

  function installSniffer() {
    const script = document.createElement("script");
    script.textContent = `(${function () {
      if (window.__snapstickSniffer) return;
      window.__snapstickSniffer = true;
      const seen = [];
      const keep = url => {
        try {
          const parsed = new URL(url, location.href);
          if (parsed.username || parsed.password) return;
          if (!/^https?:$/.test(parsed.protocol)) return;
          if (!/\.(m3u8|mpd|mp4|webm|mov|m4v)(\?|#|$)/i.test(parsed.pathname + parsed.search)) return;
          seen.push(parsed.href);
          document.documentElement.setAttribute("data-snapstick-manifests", JSON.stringify(seen.slice(-40)));
        } catch { /* ignore malformed request URLs */ }
      };
      const origFetch = window.fetch;
      if (origFetch) {
        window.fetch = function (input, init) {
          try { keep(typeof input === "string" ? input : input && input.url); }
          catch { /* the page's fetch still runs */ }
          return origFetch.apply(this, arguments);
        };
      }
      const origOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) {
        try { keep(url); }
        catch { /* the page's XHR still runs */ }
        return origOpen.apply(this, arguments);
      };
    }})();`;
    document.documentElement.append(script);
    script.remove();
  }

  function resourceNames() {
    const names = performance.getEntriesByType("resource").map(entry => entry.name);
    const raw = document.documentElement.getAttribute("data-snapstick-manifests");
    if (raw) {
      try { names.push(...JSON.parse(raw)); }
      catch { /* page attribute is only a hint */ }
    }
    return names;
  }

  function pageContext(el) {
    const metas = {};
    for (const meta of document.querySelectorAll("meta")) {
      const key = (meta.getAttribute("property") || meta.getAttribute("name") || "").toLowerCase();
      if (key && meta.content) metas[key] = meta.content.trim();
    }
    const headings = [...document.querySelectorAll("h1, h2")].map(node => (node.innerText || "").trim()).filter(Boolean).slice(0, 4);
    const scope = (el && typeof el.closest === "function" && el.closest("article, [role='article']")) || document.body;
    const buttons = scope ? [...scope.querySelectorAll("a, button")].map(node => (node.innerText || "").trim()).filter(text => text && text.length < 60).slice(0, 12) : [];
    const nearby = scope ? [...scope.querySelectorAll("p, h1, h2, h3")].map(node => (node.innerText || "").trim()).filter(text => text.length > 20).slice(0, 6).join(" ") : "";
    return M.swipeContext({pageUrl: location.href, title: document.title, metas, headings, buttons, nearby});
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",", 2)[1] || "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function recordVideo(video) {
    if (!video || video.mediaKeys || typeof video.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      throw new Error("visible recording is unavailable");
    }
    const stream = video.captureStream();
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8" : "video/webm";
    const recorder = new MediaRecorder(stream, {mimeType: mime});
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    const ms = video.paused || video.ended
      ? 0
      : Math.min(8000, Math.max(1000, Number.isFinite(video.duration) ? (video.duration - video.currentTime) * 1000 : 8000));
    if (ms < 500) throw new Error("video is not playing");
    recorder.start();
    await new Promise(resolve => setTimeout(resolve, ms));
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, {type: "video/webm"});
    if (!blob.size) throw new Error("empty recording");
    return blobToBase64(blob);
  }

  function start() {
    const ids = new WeakMap();
    let seq = 0;
    const idFor = el => {
      if (!ids.has(el)) ids.set(el, "m" + (++seq));
      return ids.get(el);
    };
    const describe = found => {
      if (!found) return null;
      return {id: idFor(found.el), el: found.el, media: found.media, rect: plainRect(found.el)};
    };

    const host = document.createElement("div");
    host.setAttribute("data-snapstick-ui", "");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none";
    const root = host.attachShadow({mode: "open"});
    const style = document.createElement("style");
    style.textContent = `
      .band { position:fixed; border:2px dashed #f4f7fb; background:rgba(255,255,255,.08); pointer-events:none; }
      .box { position:fixed; border:2px solid #3dff9a; box-shadow:0 0 0 1px rgba(0,0,0,.45); pointer-events:auto; cursor:pointer; }
      .box.hover { border-style:dashed; border-color:#d7e2ef; pointer-events:none; }
      .box.cut { border-color:#ff6b6b; }
      .badge { position:absolute; top:-10px; left:-10px; min-width:22px; height:22px; padding:0 6px; border-radius:11px;
        background:#143024; color:#e9fff4; font:600 12px/22px system-ui,sans-serif; pointer-events:none; }
      .bar { position:fixed; left:12px; right:12px; bottom:12px; display:flex; gap:10px; align-items:center; pointer-events:auto;
        background:#17202b; color:#f4f7fb; font:13px/1.4 system-ui,sans-serif; padding:10px 12px; border-radius:10px;
        box-shadow:0 8px 28px rgba(0,0,0,.28); }
      input { flex:1; min-width:0; border:0; border-radius:6px; padding:6px 8px; font:13px system-ui,sans-serif; }
      .toast { position:fixed; top:12px; left:12px; max-width:420px; padding:12px 14px; border-radius:10px; pointer-events:none;
        background:#17202b; color:white; font:14px/1.4 system-ui,sans-serif; box-shadow:0 8px 28px rgba(0,0,0,.28); }
    `;
    const layer = document.createElement("div");
    const bar = document.createElement("div");
    bar.className = "bar";
    const hint = document.createElement("div");
    hint.textContent = "Drag or hover · click a check to drop · Shift-drag removes · Backspace undoes · Enter saves · Esc cancels";
    const note = document.createElement("input");
    note.setAttribute("data-snapstick-note", "");
    note.placeholder = "Tag or note — Enter saves, empty Enter skips";
    note.maxLength = 200;
    bar.append(hint, note);
    root.append(style, layer, bar);
    document.documentElement.append(host);

    let state = M.createSelection();
    let drag = null;
    let hover = null;
    let busy = false;
    let swallowClick = false;
    const armedAt = performance.now();

    function candidates(rect) {
      return M.mediaInRect(allElements(), rect, location.href).map(item => ({...item, id: idFor(item.el)}));
    }

    function render() {
      layer.replaceChildren();
      const preview = drag ? M.dragPreview(state, drag.found, drag.shift) : state.items;
      const previewIds = new Set(preview.map(item => item.id));
      const draw = drag && drag.shift ? state.items : preview;
      for (const [index, item] of draw.entries()) {
        const rect = plainRect(item.el);
        const box = document.createElement("div");
        const removed = drag && drag.shift && !previewIds.has(item.id);
        box.className = removed ? "box cut" : "box";
        box.dataset.snapstickToggle = item.id;
        box.style.left = rect.x + "px";
        box.style.top = rect.y + "px";
        box.style.width = Math.max(0, rect.width) + "px";
        box.style.height = Math.max(0, rect.height) + "px";
        if (!removed) {
          const badge = document.createElement("div");
          badge.className = "badge";
          badge.textContent = M.badgeText(preview.indexOf(item));
          box.append(badge);
        }
        layer.append(box);
      }
      if (!drag && hover && !previewIds.has(hover.id)) {
        const rect = plainRect(hover.el);
        const box = document.createElement("div");
        box.className = "box hover";
        box.style.left = rect.x + "px";
        box.style.top = rect.y + "px";
        box.style.width = rect.width + "px";
        box.style.height = rect.height + "px";
        layer.append(box);
      }
      if (drag && drag.moved) {
        const band = document.createElement("div");
        band.className = "band";
        const rect = normalized(drag.origin, drag.current);
        band.style.left = rect.x + "px";
        band.style.top = rect.y + "px";
        band.style.width = rect.width + "px";
        band.style.height = rect.height + "px";
        layer.append(band);
      }
    }

    function toast(text) {
      const node = document.createElement("div");
      node.className = "toast";
      node.setAttribute("data-snapstick-ui", "");
      node.textContent = text;
      root.append(node);
      setTimeout(() => node.remove(), 3200);
    }

    function stop() {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("mousemove", onMouseMove, true);
      document.removeEventListener("mouseup", onMouseUp, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("contextmenu", onContext, true);
      host.remove();
      alive = null;
    }

    async function commit() {
      if (busy || state.cancelled) return;
      if (drag) finishDrag();
      const hoverItem = hover;
      state = M.commitSelection(state, note.value, hoverItem);
      const chosen = state.committed.items;
      if (!chosen.length) {
        toast("No media highlighted. Drag a region or hover a photo or video.");
        state = {...state, committed: null};
        return;
      }
      busy = true;
      hint.textContent = "Saving…";
      const network = M.networkMedia(resourceNames());
      const context = pageContext(chosen[0] && chosen[0].el);
      const items = [];
      for (const item of chosen) {
        const delivery = M.planDelivery(item.media, network.manifests, location.href, network.files);
        const record = {
          kind: item.media.kind,
          sourceUrl: delivery.sourceUrl || item.media.sourceUrl || "",
          fallbackUrl: delivery.fallbackUrl || item.media.fallbackUrl || "",
          posterUrl: item.media.posterUrl || "",
          width: item.media.width || 0,
          height: item.media.height || 0,
          duration: item.media.duration,
          drm: Boolean(item.media.drm),
          mse: Boolean(item.media.mse),
          delivery: delivery.mode,
          method: delivery.method,
          resolution: delivery.resolution || item.media.resolution || "",
          bitrate: delivery.bitrate,
          rule: delivery.rule || item.media.rule || "",
          manifestUrl: delivery.manifestUrl || "",
          variantUrl: delivery.variantUrl || "",
          pageUrl: delivery.pageUrl || "",
          fallback: Boolean(delivery.fallback),
          reason: delivery.reason || "",
          rect: plainRect(item.el)
        };
        if (delivery.mode === "manifest" && record.manifestUrl) {
          try {
            const response = await fetch(record.manifestUrl, {credentials: "include"});
            if (response.ok) {
              const best = M.bestStreamVariant(await response.text(), record.manifestUrl);
              if (best) {
                record.variantUrl = best.url;
                record.bitrate = best.bandwidth;
                if (best.resolution) record.resolution = best.resolution;
              }
            }
          } catch { /* the host can still read the master playlist */ }
        }
        if (delivery.mode === "record" && item.el && item.el.tagName === "VIDEO") {
          hint.textContent = "Recording visible playback…";
          try { record.recordingBase64 = await recordVideo(item.el); record.recordingExt = "webm"; }
          catch { record.delivery = "screenshot"; }
        }
        items.push(record);
      }
      host.style.display = "none";
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      try {
        const result = await chrome.runtime.sendMessage({
          type: "snapstick-media-save",
          pageUrl: location.href,
          title: document.title,
          note: state.committed.note,
          context,
          dpr: window.devicePixelRatio || 1,
          innerWidth: window.innerWidth,
          items
        });
        stop();
        const done = document.createElement("div");
        done.setAttribute("data-snapstick-ui", "");
        done.style.cssText = "all:initial;position:fixed;z-index:2147483647;top:12px;left:12px;max-width:460px;padding:12px 14px;border-radius:10px;background:#17202b;color:white;font:14px/1.4 system-ui,sans-serif";
        done.textContent = result && result.error ? result.error : (result && result.text) || "Saved to the SnapStick swipe file.";
        document.documentElement.append(done);
        setTimeout(() => done.remove(), 3600);
      } catch (error) {
        host.style.display = "";
        busy = false;
        toast(error.message || "Could not save.");
      }
    }

    function onContext(event) {
      if (!alive) return;
      M.absorbContextMenu(event);
    }

    function onMouseDown(event) {
      if (!alive || busy || event.button !== 0) return;
      const path = event.composedPath();
      const toggle = path.find(node => node && node.dataset && node.dataset.snapstickToggle);
      if (toggle && !event.shiftKey) return;
      if (path.some(node => node && node.dataset && node.dataset.snapstickNote !== undefined)) return;
      event.preventDefault();
      event.stopPropagation();
      drag = {origin: {x: event.clientX, y: event.clientY}, current: {x: event.clientX, y: event.clientY}, shift: event.shiftKey, moved: false, found: []};
    }

    function onMouseMove(event) {
      if (!alive || busy) return;
      if (!drag) {
        hover = describe(M.findMedia(stackAt(event.clientX, event.clientY), event.clientX, event.clientY, location.href));
        render();
        return;
      }
      drag.current = {x: event.clientX, y: event.clientY};
      if (Math.abs(drag.current.x - drag.origin.x) + Math.abs(drag.current.y - drag.origin.y) > 5) drag.moved = true;
      drag.found = drag.moved ? candidates(normalized(drag.origin, drag.current)) : [];
      render();
    }

    function finishDrag() {
      if (!drag) return;
      if (!drag.moved) {
        const hit = describe(M.findMedia(stackAt(drag.origin.x, drag.origin.y), drag.origin.x, drag.origin.y, location.href));
        if (hit) state = M.toggleSelection(state, hit.id, hit);
      } else {
        state = M.applyDrag(state, drag.found, drag.shift);
      }
      drag = null;
    }

    function onMouseUp(event) {
      if (!alive || !drag || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      finishDrag();
      // The click that follows this mouseup would land on the highlight we just
      // drew and toggle the item back off. Swallow that one click.
      swallowClick = true;
      render();
    }

    function onClick(event) {
      if (!alive || busy) return;
      if (swallowClick) {
        swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const toggle = event.composedPath().find(node => node && node.dataset && node.dataset.snapstickToggle);
      if (!toggle) return;
      event.preventDefault();
      event.stopPropagation();
      state = M.toggleSelection(state, toggle.dataset.snapstickToggle, null);
      render();
    }

    function onKeyDown(event) {
      if (!alive || busy) return;
      if (event.altKey && event.shiftKey && (event.key === "0" || event.key === ")" || event.key === "-" || event.key === "_")) {
        event.preventDefault();
      }
      const intent = M.keyIntent(event, note.value && event.composedPath().includes(note) ? note.value : "");
      if (!intent) return;
      if (intent === "edit-note") return;
      event.preventDefault();
      event.stopPropagation();
      if (intent === "cancel") { stop(); return; }
      if (intent === "backspace") { state = M.backspaceSelection(state); render(); return; }
      if (intent === "commit") void commit();
    }

    function onKeyUp(event) {
      if (!alive || busy) return;
      if (M.shouldSaveOnHotkeyRelease(armedAt, {
        type: "keyup",
        key: event.key,
        shift: event.shiftKey,
        alt: event.altKey
      }, performance.now())) void commit();
    }

    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("mousemove", onMouseMove, true);
    document.addEventListener("mouseup", onMouseUp, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("contextmenu", onContext, true);
    installSniffer();
    render();
    alive = {stop};
    return alive;
  }

  function normalized(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return {x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y)};
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (!message || message.type !== "snapstick-media-arm") return;
    if (alive) { respond({ok: true, already: true}); return; }
    let topFrame = true;
    try { topFrame = window.top === window; }
    catch { topFrame = false; }
    if (!topFrame) { respond({ok: false, error: "The grab runs in the top page."}); return; }
    start();
    respond({ok: true});
  });
})();
