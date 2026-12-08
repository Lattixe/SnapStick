/* Pure media-grab planning. No chrome.* and no network.
   The page session and the Node fixture tests both use this file.
   It never reads cookies, storage, or DRM license data. */
(function (factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  globalThis.SnapStickMedia = api;
})(function () {
  const ARM_GRACE_MS = 450;
  const MIN_EDGE = 8;

  function classifySource(url) {
    const value = String(url || "");
    if (!value) return {kind: "unknown", direct: false};
    if (value.startsWith("blob:")) return {kind: "blob", direct: false};
    if (value.startsWith("data:")) return {kind: "data", direct: false};
    let parsed;
    try { parsed = new URL(value); }
    catch { return {kind: "unknown", direct: false}; }
    if (parsed.username || parsed.password) return {kind: "credential", direct: false};
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return {kind: "unknown", direct: false};
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith(".m3u8")) return {kind: "hls", direct: false, manifest: true};
    if (path.endsWith(".mpd")) return {kind: "dash", direct: false, manifest: true};
    const file = path.match(/\.(mp4|webm|mov|m4v|ogv|png|jpe?g|gif|webp|avif|svg)$/);
    if (file) {
      const ext = file[0] === ".jpeg" ? ".jpg" : file[0];
      return {kind: "file", direct: true, ext};
    }
    return {kind: "unknown", direct: false};
  }

  function rememberMediaUrl(url, baseHref) {
    let parsed;
    try { parsed = new URL(url, baseHref); }
    catch { return null; }
    const info = classifySource(parsed.href);
    if (info.kind === "credential") return null;
    if (!(info.manifest || info.direct || info.kind === "hls" || info.kind === "dash")) return null;
    if (info.kind === "file" && !/\.(mp4|webm|mov|m4v|m3u8|mpd)$/i.test(parsed.pathname)) return null;
    return parsed.href;
  }

  function manifestsFromResourceNames(names) {
    const out = [];
    for (const name of names || []) {
      const kept = rememberMediaUrl(name);
      if (kept && classifySource(kept).manifest && !out.includes(kept)) out.push(kept);
    }
    return out;
  }

  function parseSrcset(value, baseHref) {
    const items = [];
    if (!value) return items;
    for (const part of String(value).split(",")) {
      const bits = part.trim().split(/\s+/).filter(Boolean);
      if (!bits.length) continue;
      let absolute;
      try { absolute = new URL(bits[0], baseHref).href; }
      catch { continue; }
      const desc = bits[1] || "";
      let width = 0;
      let density = 1;
      if (/^\d+(\.\d+)?w$/.test(desc)) width = parseFloat(desc);
      else if (/^\d+(\.\d+)?x$/.test(desc)) density = parseFloat(desc);
      items.push({url: absolute, width, density, score: width > 0 ? width : density * 100000});
    }
    return items;
  }

  function bestFromSrcset(values, baseHref, fallback) {
    let best = null;
    for (const value of values) {
      for (const item of parseSrcset(value, baseHref)) {
        if (!best || item.score > best.score || (item.score === best.score && item.url.length > best.url.length)) best = item;
      }
    }
    if (best) return best.url;
    if (!fallback) return "";
    try { return new URL(fallback, baseHref).href; }
    catch { return String(fallback); }
  }

  function bestBackgroundUrl(css, baseHref) {
    if (!css || css === "none") return "";
    const set = /image-set\((.*)\)/i.exec(css);
    if (set) {
      const parts = [];
      const re = /url\((["']?)(.*?)\1\)\s*(\d+(?:\.\d+)?x)?/gi;
      let match;
      while ((match = re.exec(set[1]))) parts.push({url: match[2], score: match[3] ? parseFloat(match[3]) : 1});
      parts.sort((a, b) => b.score - a.score);
      if (parts[0]) {
        try { return new URL(parts[0].url, baseHref).href; }
        catch { return parts[0].url; }
      }
    }
    const urls = [];
    const re = /url\((["']?)(.*?)\1\)/gi;
    let match;
    while ((match = re.exec(css))) urls.push(match[2]);
    if (!urls.length) return "";
    try { return new URL(urls[urls.length - 1], baseHref).href; }
    catch { return urls[urls.length - 1]; }
  }

  function tagOf(el) {
    return String(el && el.tagName || "").toUpperCase();
  }

  function isOurUI(el) {
    if (!el) return false;
    if (el.dataset && Object.prototype.hasOwnProperty.call(el.dataset, "snapstickUi")) return true;
    if (typeof el.closest === "function" && el.closest("[data-snapstick-ui]")) return true;
    return false;
  }

  function isShown(el) {
    if (!el || el.hidden) return false;
    if (el._fake || typeof getComputedStyle !== "function" || el.nodeType !== 1) return true;
    try {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    } catch { /* layout can throw on disconnected nodes */ }
    return true;
  }

  function pointerEvents(el) {
    if (el.pointerEvents) return el.pointerEvents;
    const attr = el.getAttribute && el.getAttribute("data-pointer-events");
    if (attr) return attr;
    if (!el._fake && typeof getComputedStyle === "function" && el.nodeType === 1) {
      try { return getComputedStyle(el).pointerEvents || "auto"; }
      catch { return "auto"; }
    }
    return "auto";
  }

  function rectOf(el) {
    if (el && typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      return {x: rect.x ?? rect.left ?? 0, y: rect.y ?? rect.top ?? 0, width: rect.width || 0, height: rect.height || 0};
    }
    return el.rect || {x: 0, y: 0, width: 0, height: 0};
  }

  function contains(rect, x, y) {
    return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
  }

  function intersects(a, b) {
    if (!a || !b) return false;
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  }

  function childImages(el) {
    if (!el) return [];
    // Fixture nodes carry their own querySelectorAll. Real shadow roots do not
    // appear in a light-DOM query, so walk those separately.
    if (el._fake || typeof el.querySelectorAll !== "function") {
      const out = [];
      for (const child of el.children || []) {
        if (tagOf(child) === "IMG") out.push(child);
        out.push(...childImages(child));
      }
      return out;
    }
    let out = [];
    try { out = [...el.querySelectorAll("img")]; }
    catch { out = []; }
    const hosts = typeof el.querySelectorAll === "function" ? [...el.querySelectorAll("*")] : [];
    if (el.shadowRoot) hosts.push(el);
    for (const host of hosts) {
      if (host.shadowRoot) out.push(...childImages(host.shadowRoot));
    }
    return out;
  }

  function attr(el, name) {
    if (el && typeof el.getAttribute === "function") return el.getAttribute(name) || "";
    return "";
  }

  function sourceValues(el) {
    const values = [];
    const own = attr(el, "srcset") || attr(el, "data-srcset") || el.srcset || "";
    if (own) values.push(own);
    const parent = el.parentElement;
    if (parent && tagOf(parent) === "PICTURE") {
      const sources = typeof parent.querySelectorAll === "function"
        ? [...parent.querySelectorAll("source")]
        : (parent.children || []).filter(child => tagOf(child) === "SOURCE");
      for (const source of sources) {
        const value = attr(source, "srcset") || source.srcset || "";
        if (value) values.push(value);
      }
    }
    return values;
  }

  function videoSourceUrls(el) {
    const nodes = typeof el.querySelectorAll === "function"
      ? [...el.querySelectorAll("source")]
      : (el.children || []).filter(child => tagOf(child) === "SOURCE");
    const urls = [];
    for (const source of nodes) {
      const url = source.src || attr(source, "src");
      if (url) urls.push(url);
    }
    return urls;
  }

  function bestVideoUrl(el, baseHref) {
    const current = el.currentSrc || el.src || attr(el, "src") || "";
    const all = [current, ...videoSourceUrls(el)].filter(Boolean).map(url => {
      try { return new URL(url, baseHref).href; }
      catch { return url; }
    });
    return all.find(url => classifySource(url).direct)
      || all.find(url => classifySource(url).manifest)
      || all[0]
      || "";
  }

  function backgroundOf(el) {
    if (typeof el.backgroundImage === "string") return el.backgroundImage;
    if (!el._fake && typeof getComputedStyle === "function" && el.nodeType === 1) {
      try { return getComputedStyle(el).backgroundImage || ""; }
      catch { return ""; }
    }
    return "";
  }

  function readMedia(el, baseHref) {
    if (!el || isOurUI(el) || !isShown(el)) return null;
    const tag = tagOf(el);
    if (tag === "IMG") {
      const current = el.currentSrc || "";
      const src = el.src || attr(el, "src");
      const sourceUrl = bestFromSrcset(sourceValues(el), baseHref, current || src);
      if (!sourceUrl) return null;
      return {
        kind: "image",
        sourceUrl,
        displayedUrl: current || src || sourceUrl,
        width: el.naturalWidth || el.width || 0,
        height: el.naturalHeight || el.height || 0,
        duration: null,
        drm: false,
        mse: false
      };
    }
    if (tag === "VIDEO") {
      const sourceUrl = bestVideoUrl(el, baseHref);
      const poster = el.poster || attr(el, "poster") || "";
      let posterUrl = "";
      if (poster) {
        try { posterUrl = new URL(poster, baseHref).href; }
        catch { posterUrl = poster; }
      }
      return {
        kind: "video",
        sourceUrl,
        posterUrl,
        displayedUrl: el.currentSrc || sourceUrl,
        width: el.videoWidth || el.width || 0,
        height: el.videoHeight || el.height || 0,
        duration: Number.isFinite(el.duration) ? el.duration : null,
        drm: Boolean(el.mediaKeys || el.dataset && el.dataset.drm === "true"),
        mse: Boolean(el.mse || (el.dataset && el.dataset.mse === "true") || classifySource(sourceUrl).kind === "blob")
      };
    }
    if (tag === "CANVAS") {
      const box = rectOf(el);
      if (box.width < MIN_EDGE || box.height < MIN_EDGE) return null;
      return {kind: "canvas", sourceUrl: "", width: el.width || box.width, height: el.height || box.height, duration: null, drm: false, mse: false};
    }
    if (tag === "HTML" || tag === "BODY") return null;
    const background = bestBackgroundUrl(backgroundOf(el), baseHref);
    if (!background) return null;
    const box = rectOf(el);
    return {
      kind: "background",
      sourceUrl: background,
      displayedUrl: background,
      width: Math.round(box.width),
      height: Math.round(box.height),
      duration: null,
      drm: false,
      mse: false
    };
  }

  function pointerNoneImage(el, x, y, baseHref) {
    const images = childImages(el).reverse();
    for (const image of images) {
      if (pointerEvents(image) !== "none") continue;
      if (!contains(rectOf(image), x, y)) continue;
      const media = readMedia(image, baseHref);
      if (media) return {el: image, media};
    }
    return null;
  }

  function findMedia(stack, x, y, baseHref) {
    let searchedChildren = false;
    for (const el of stack || []) {
      if (!el || isOurUI(el) || !isShown(el)) continue;
      // Only the element that actually received the hit can be covering a
      // pointer-events:none image. Searching body on every move walks the page.
      if (!searchedChildren) {
        searchedChildren = true;
        const painted = pointerNoneImage(el, x, y, baseHref);
        if (painted) return painted;
      }
      const media = readMedia(el, baseHref);
      if (media) return {el, media};
    }
    return null;
  }

  function mediaInRect(elements, rect, baseHref) {
    const found = [];
    const seen = new Set();
    for (const el of elements || []) {
      if (!el || seen.has(el) || isOurUI(el) || !isShown(el)) continue;
      if (tagOf(el) === "HTML" || tagOf(el) === "BODY") continue;
      const box = rectOf(el);
      if (box.width < MIN_EDGE || box.height < MIN_EDGE || !intersects(box, rect)) continue;
      const media = readMedia(el, baseHref);
      if (!media) continue;
      seen.add(el);
      found.push({id: el.id || media.sourceUrl, el, rect: box, media});
    }
    found.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x || String(a.id).localeCompare(String(b.id)));
    return found;
  }

  function planDelivery(media, manifests) {
    if (!media) return {mode: "screenshot"};
    if (media.drm) return {mode: "visible-only", reason: "drm"};
    if (media.kind === "canvas") return {mode: "screenshot"};
    if (media.kind === "image" || media.kind === "background") {
      const info = classifySource(media.sourceUrl);
      if (info.kind === "credential") return {mode: "screenshot", reason: "credential-url"};
      if (info.direct || (info.kind === "unknown" && /^https?:/i.test(media.sourceUrl || ""))) return {mode: "download"};
      return {mode: "screenshot"};
    }
    if (media.kind === "video") {
      const info = classifySource(media.sourceUrl);
      if (info.kind === "credential") return {mode: "screenshot", reason: "credential-url"};
      if (info.direct) return {mode: "download", ext: info.ext || ".mp4"};
      if (info.manifest) return {mode: "manifest", manifestUrl: media.sourceUrl};
      const manifest = (manifests || []).find(url => classifySource(url).manifest);
      if ((info.kind === "blob" || media.mse || !media.sourceUrl) && manifest) return {mode: "manifest", manifestUrl: manifest};
      if (info.kind === "blob" || media.mse) return {mode: "record"};
      if (/^https?:/i.test(media.sourceUrl || "")) return {mode: "download"};
      return {mode: "screenshot"};
    }
    return {mode: "screenshot"};
  }

  function createSelection() {
    return {items: [], cancelled: false, committed: null};
  }

  function addItems(state, found) {
    const items = state.items.slice();
    const seen = new Set(items.map(item => item.id));
    for (const item of found || []) {
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push({id: item.id, rect: item.rect, media: item.media, el: item.el});
    }
    return {...state, items, cancelled: false, committed: null};
  }

  function toggleSelection(state, id, itemIfMissing) {
    const index = state.items.findIndex(item => item.id === id);
    if (index >= 0) {
      const items = state.items.slice();
      items.splice(index, 1);
      return {...state, items, cancelled: false, committed: null};
    }
    if (!itemIfMissing) return state;
    return addItems(state, [itemIfMissing]);
  }

  function applyDrag(state, found, subtract) {
    if (subtract) {
      const kill = new Set((found || []).map(item => item.id));
      return {...state, items: state.items.filter(item => !kill.has(item.id)), cancelled: false, committed: null};
    }
    return addItems(state, found);
  }

  function dragPreview(state, found, subtract) {
    return applyDrag(state, found, subtract).items;
  }

  function backspaceSelection(state) {
    return {...state, items: state.items.slice(0, -1), cancelled: false, committed: null};
  }

  function commitSelection(state, note, hover) {
    const items = state.items.length ? state.items.slice() : (hover ? [hover] : []);
    return {...state, committed: {items, note: String(note || "").trim()}, cancelled: false};
  }

  function cancelSelection(state) {
    return {...state, cancelled: true, committed: null, items: []};
  }

  function badgeText(index) {
    return "✓ " + (index + 1);
  }

  function keyIntent(event, noteValue) {
    if (!event) return null;
    if (event.key === "Escape") return "cancel";
    if (event.key === "Enter") return "commit";
    if (event.key === "Backspace" && !noteValue) return "backspace";
    if (event.key === "Backspace") return "edit-note";
    return null;
  }

  function shouldSaveOnHotkeyRelease(armedAt, event, now) {
    // Shift+Alt+- is the tray hotkey. Its keyup is not a save: the overlay is
    // injected after the key is already down, and letting go is how a drag
    // starts. Enter commits that session. Alt+Shift+0 is the in-page fallback
    // and can still save on keyup once this overlay is listening.
    if (!event || event.type !== "keyup") return false;
    if (!event.shift || !event.alt) return false;
    if (event.key !== "0" && event.key !== ")") return false;
    if (typeof armedAt !== "number" || now - armedAt < ARM_GRACE_MS) return false;
    return true;
  }

  function absorbContextMenu(event) {
    if (!event) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (typeof event.stopPropagation === "function") event.stopPropagation();
  }

  return {
    ARM_GRACE_MS,
    MIN_EDGE,
    classifySource,
    rememberMediaUrl,
    manifestsFromResourceNames,
    parseSrcset,
    bestFromSrcset,
    bestBackgroundUrl,
    readMedia,
    findMedia,
    mediaInRect,
    planDelivery,
    rectOf,
    intersects,
    contains,
    createSelection,
    addItems,
    toggleSelection,
    applyDrag,
    dragPreview,
    backspaceSelection,
    commitSelection,
    cancelSelection,
    badgeText,
    keyIntent,
    shouldSaveOnHotkeyRelease,
    absorbContextMenu
  };
});
