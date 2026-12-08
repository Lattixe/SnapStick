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
    const hay = (parsed.pathname + parsed.search).toLowerCase();
    if (hay.includes(".m3u8")) return {kind: "hls", direct: false, manifest: true};
    if (hay.includes(".mpd")) return {kind: "dash", direct: false, manifest: true};
    const file = parsed.pathname.toLowerCase().match(/\.(mp4|webm|mov|m4v|ogv|png|jpe?g|gif|webp|avif|svg)$/);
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

  const LAZY_ATTRS = [
    "data-src", "data-original", "data-original-src", "data-lazy-src", "data-lazy",
    "data-hi-res", "data-hires", "data-full-src", "data-full", "data-zoom-image",
    "data-large-src", "data-src-large", "data-image", "data-url"
  ];

  function absoluteUrl(url, baseHref) {
    try { return new URL(url, baseHref || undefined).href; }
    catch { return ""; }
  }

  function upgradeTwitter(url) {
    if (!url.searchParams.has("name") || url.searchParams.get("name") === "orig") return "";
    url.searchParams.set("name", "orig");
    return url.href;
  }

  function upgradePinterest(url) {
    const next = url.pathname.replace(/\/(?:\d+x\d*|\d*x\d+)\//, "/originals/");
    if (next === url.pathname) return "";
    url.pathname = next;
    return url.href;
  }

  function upgradeMeta(url) {
    if (!url.searchParams.has("stp")) return "";
    url.searchParams.delete("stp");
    return url.href;
  }

  function upgradeShopify(url) {
    const next = url.pathname.replace(/_(\d+x\d*|x\d+|\d+x)(@\dx)?(?=\.(avif|gif|jpe?g|png|webp)$)/i, "");
    if (next === url.pathname) return "";
    url.pathname = next;
    return url.href;
  }

  function cloudinaryTransform(segment) {
    if (!segment || /^v\d+$/.test(segment)) return false;
    if (segment.includes(",")) return true;
    return /^(a|ac|af|ar|b|bo|c|co|cs|d|dl|dn|dpr|du|e|eo|f|fl|fps|g|h|ki|l|o|pg|q|r|so|sp|t|vc|vs|w|x|y|z)_/.test(segment);
  }

  function upgradeCloudinary(url) {
    const parts = url.pathname.split("/");
    const upload = parts.indexOf("upload");
    if (upload < 0) return "";
    let count = 0;
    for (let i = upload + 1; i < parts.length; i += 1) {
      if (!cloudinaryTransform(parts[i])) break;
      count += 1;
    }
    if (!count) return "";
    parts.splice(upload + 1, count);
    url.pathname = parts.join("/");
    return url.href;
  }

  function upgradeImgix(url) {
    if (url.searchParams.has("s") || url.searchParams.has("signature")) return "";
    const strip = ["w", "h", "fit", "q", "auto", "dpr", "crop", "ar", "fm", "blur", "sharp", "max-w", "max-h", "min-w", "min-h", "rect", "pad"];
    let changed = false;
    for (const key of strip) {
      if (url.searchParams.has(key)) { url.searchParams.delete(key); changed = true; }
    }
    return changed ? url.href : "";
  }

  function upgradeGoogle(url) {
    const next = url.pathname.replace(/=(?:s\d+|w\d+(?:-h\d+)?|h\d+)(?:-[a-z0-9-]+)?$/i, "=s0");
    if (next === url.pathname) return "";
    url.pathname = next;
    return url.href;
  }

  const CDN_RULES = [
    {id: "twitter", test: host => /(^|\.)twimg\.com$/.test(host), apply: upgradeTwitter},
    {id: "pinterest", test: host => /(^|\.)pinimg\.com$/.test(host), apply: upgradePinterest},
    {id: "meta", test: host => /(^|\.)cdninstagram\.com$/.test(host) || /(^|\.)fbcdn\.net$/.test(host), apply: upgradeMeta},
    {id: "shopify", test: host => /(^|\.)shopify\.com$/.test(host) || host.includes("shopifycdn"), apply: upgradeShopify},
    {id: "cloudinary", test: host => /(^|\.)cloudinary\.com$/.test(host), apply: upgradeCloudinary},
    {id: "imgix", test: host => /(^|\.)imgix\.net$/.test(host), apply: upgradeImgix},
    {id: "google", test: host => /(^|\.)googleusercontent\.com$/.test(host) || /(^|\.)ggpht\.com$/.test(host), apply: upgradeGoogle}
  ];

  function upgradeUrl(raw) {
    let parsed;
    try { parsed = new URL(raw); }
    catch { return {url: String(raw || ""), rule: ""}; }
    const host = parsed.hostname.toLowerCase();
    for (const rule of CDN_RULES) {
      if (!rule.test(host)) continue;
      const next = rule.apply(new URL(parsed.href));
      if (next && next !== parsed.href) return {url: next, rule: rule.id};
    }
    return {url: parsed.href, rule: ""};
  }

  function pixelHint(url) {
    const text = String(url || "");
    let best = 0;
    const sized = /(\d{2,5})x(\d{2,5})/g;
    let match;
    while ((match = sized.exec(text))) best = Math.max(best, Number(match[1]), Number(match[2]));
    const progressive = /(?:^|[^0-9])(\d{3,4})p(?:[^0-9]|$)/gi;
    while ((match = progressive.exec(text))) best = Math.max(best, Number(match[1]));
    const name = /[?&]name=(orig|large|medium|small|tiny)\b/i.exec(text);
    const named = {orig: 100000, large: 4096, medium: 1200, small: 680, tiny: 120};
    if (name) best = Math.max(best, named[name[1].toLowerCase()] || 0);
    return best;
  }

  function isPlaceholder(url) {
    const value = String(url || "");
    if (!value || value.startsWith("data:") || value.startsWith("blob:")) return true;
    return /(?:1x1|blank|pixel|placeholder|spacer|transparent)/i.test(value);
  }

  function pushCandidate(list, url, baseHref, meta) {
    const absolute = absoluteUrl(url, baseHref);
    if (!absolute || classifySource(absolute).kind === "credential") return;
    const placeholder = isPlaceholder(absolute);
    const hinted = pixelHint(absolute);
    const width = meta.width || 0;
    const score = placeholder ? -1 : (width > 0 ? width : (meta.density > 1 ? meta.density * 100000 : Math.max(hinted, 1)));
    const resolution = width > 0 ? width + "w" : (hinted > 1 && hinted < 100000 ? hinted + "px" : "");
    list.push({url: absolute, score, via: meta.via, resolution, rule: "", fallbackUrl: ""});
    const upgraded = upgradeUrl(absolute);
    if (!upgraded.rule) return;
    list.push({
      url: upgraded.url,
      score: score + 1,
      via: meta.via,
      resolution: resolution || "original",
      rule: upgraded.rule,
      fallbackUrl: absolute
    });
  }

  function imageCandidates(el, baseHref) {
    const list = [];
    for (const value of sourceValues(el)) {
      for (const item of parseSrcset(value, baseHref)) {
        pushCandidate(list, item.url, baseHref, {width: item.width, density: item.density, via: "srcset"});
      }
    }
    const current = el.currentSrc || "";
    const src = el.src || attr(el, "src");
    if (current) pushCandidate(list, current, baseHref, {width: 0, density: 1, via: "current"});
    if (src && src !== current) pushCandidate(list, src, baseHref, {width: 0, density: 1, via: "src"});
    for (const name of LAZY_ATTRS) {
      const value = attr(el, name);
      if (value) pushCandidate(list, value, baseHref, {width: 0, density: 1, via: "lazy"});
    }
    return list;
  }

  function bestCandidate(list) {
    let best = null;
    for (const item of list || []) {
      if (!best || item.score > best.score || (item.score === best.score && item.rule && !best.rule)) best = item;
    }
    return best;
  }

  function methodFor(candidate) {
    if (!candidate || !/^https?:/i.test(candidate.url) || isPlaceholder(candidate.url)) return "screenshot";
    return candidate.via === "srcset" ? "srcset" : "original";
  }

  function chooseImage(el, baseHref) {
    const best = bestCandidate(imageCandidates(el, baseHref));
    if (!best) return null;
    return {...best, method: methodFor(best)};
  }

  function knownVideoSite(pageUrl) {
    let host = "";
    try { host = new URL(pageUrl).hostname.toLowerCase(); }
    catch { return false; }
    return /(^|\.)(?:youtube\.com|youtu\.be|twitter\.com|x\.com|tiktok\.com|instagram\.com|facebook\.com|fb\.watch)$/.test(host);
  }

  function bestHlsVariant(body, baseUrl) {
    const lines = String(body || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    let pending = null;
    let best = null;
    for (const line of lines) {
      if (line.startsWith("#EXT-X-STREAM-INF")) {
        const bandwidth = /BANDWIDTH=(\d+)/i.exec(line);
        const resolution = /RESOLUTION=(\d+x\d+)/i.exec(line);
        pending = {bandwidth: bandwidth ? Number(bandwidth[1]) : 0, resolution: resolution ? resolution[1] : ""};
        continue;
      }
      if (line.startsWith("#")) continue;
      if (!pending) continue;
      const url = absoluteUrl(line, baseUrl);
      if (url && (!best || pending.bandwidth > best.bandwidth)) best = {url, bandwidth: pending.bandwidth, resolution: pending.resolution};
      pending = null;
    }
    return best;
  }

  function bestDashVariant(body, baseUrl) {
    let best = null;
    for (const chunk of String(body || "").split(/<Representation\b/i).slice(1)) {
      const bandwidth = /bandwidth="(\d+)"/i.exec(chunk);
      const width = /width="(\d+)"/i.exec(chunk);
      const height = /height="(\d+)"/i.exec(chunk);
      const media = /<BaseURL[^>]*>([^<]+)<\/BaseURL>/i.exec(chunk);
      if (!media) continue;
      const url = absoluteUrl(media[1].trim(), baseUrl);
      const value = bandwidth ? Number(bandwidth[1]) : 0;
      if (url && (!best || value > best.bandwidth)) {
        best = {url, bandwidth: value, resolution: width && height ? width[1] + "x" + height[1] : ""};
      }
    }
    return best;
  }

  function bestStreamVariant(text, baseUrl) {
    const body = String(text || "");
    if (/<MPD[\s>]/i.test(body) || /<Representation\b/i.test(body)) return bestDashVariant(body, baseUrl);
    return bestHlsVariant(body, baseUrl);
  }

  function networkMedia(names) {
    const manifests = [];
    const files = [];
    for (const name of names || []) {
      const kept = rememberMediaUrl(name);
      if (!kept) continue;
      const info = classifySource(kept);
      if (info.manifest && !manifests.includes(kept)) manifests.push(kept);
      else if (info.direct && /\.(mp4|webm|mov|m4v)$/i.test(new URL(kept).pathname) && !files.includes(kept)) files.push(kept);
    }
    return {manifests, files};
  }

  function clipText(value, limit) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
  }

  function firstText(values) {
    for (const value of values) {
      const text = clipText(value, 500);
      if (text) return text;
    }
    return "";
  }

  function swipeContext(input) {
    const source = input || {};
    const metas = source.metas || {};
    const headline = firstText([metas["og:title"], metas["twitter:title"], ...(source.headings || []), source.title]);
    let copy = firstText([metas["og:description"], metas["twitter:description"], metas.description, source.nearby]);
    if (copy && copy === headline) copy = firstText([source.nearby]);
    const buttons = (source.buttons || []).map(value => clipText(value, 80)).filter(Boolean);
    const cta = buttons.find(value => /^(shop|buy|order|learn|sign|get|install|book|subscribe|apply|watch|play|download|contact|call|see)\b/i.test(value)) || "";
    const advertiser = clipText(String(firstText([metas["og:site_name"], metas.author, metas["twitter:site"], source.advertiser])).replace(/^@/, ""), 120);
    return {
      pageUrl: clipText(source.pageUrl, 2000),
      headline: clipText(headline, 200),
      copy: clipText(copy, 500),
      cta,
      advertiser
    };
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

  function chooseVideo(el, baseHref) {
    const urls = [el.currentSrc, el.src, attr(el, "src"), ...videoSourceUrls(el)];
    for (const name of LAZY_ATTRS) {
      const value = attr(el, name);
      if (value) urls.push(value);
    }
    const list = [];
    for (const url of urls) {
      if (url) pushCandidate(list, url, baseHref, {width: 0, density: 1, via: "video"});
    }
    const best = bestCandidate(list);
    if (!best) return {url: "", method: "screenshot", resolution: "", rule: "", fallbackUrl: ""};
    const info = classifySource(best.url);
    return {...best, method: info.manifest ? "manifest" : methodFor(best)};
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
      const chosen = chooseImage(el, baseHref);
      if (!chosen) return null;
      return {
        kind: "image",
        sourceUrl: chosen.url,
        fallbackUrl: chosen.fallbackUrl,
        method: chosen.method,
        resolution: chosen.resolution,
        rule: chosen.rule,
        displayedUrl: el.currentSrc || el.src || chosen.url,
        width: el.naturalWidth || el.width || 0,
        height: el.naturalHeight || el.height || 0,
        duration: null,
        drm: false,
        mse: false
      };
    }
    if (tag === "VIDEO" || tag === "AUDIO") {
      const chosen = chooseVideo(el, baseHref);
      const sourceUrl = chosen.url;
      const poster = el.poster || attr(el, "poster") || "";
      let posterUrl = "";
      if (poster) posterUrl = absoluteUrl(poster, baseHref) || poster;
      return {
        kind: tag === "AUDIO" ? "audio" : "video",
        sourceUrl,
        fallbackUrl: chosen.fallbackUrl,
        method: chosen.method,
        resolution: chosen.resolution,
        rule: chosen.rule,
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
    const upgraded = upgradeUrl(background);
    const box = rectOf(el);
    return {
      kind: "background",
      sourceUrl: upgraded.url,
      fallbackUrl: upgraded.rule ? background : "",
      method: "original",
      resolution: "",
      rule: upgraded.rule,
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

  function described(mode, extra) {
    const screenshot = mode === "screenshot" || mode === "visible-only";
    return {
      mode,
      method: extra.method || (screenshot ? "screenshot" : "original"),
      sourceUrl: extra.sourceUrl || "",
      manifestUrl: extra.manifestUrl || "",
      variantUrl: extra.variantUrl || "",
      pageUrl: extra.pageUrl || "",
      fallbackUrl: extra.fallbackUrl || "",
      resolution: extra.resolution || "",
      bitrate: extra.bitrate == null ? null : extra.bitrate,
      rule: extra.rule || "",
      fallback: extra.fallback == null ? screenshot : Boolean(extra.fallback),
      reason: extra.reason || ""
    };
  }

  function planDelivery(media, manifests, pageUrl, networkFiles) {
    if (!media) return described("screenshot", {fallback: true, reason: "no-media"});
    const carried = {
      method: media.method,
      resolution: media.resolution || "",
      fallbackUrl: media.fallbackUrl || "",
      rule: media.rule || ""
    };
    if (media.drm) return described("visible-only", {...carried, method: "screenshot", fallback: true, reason: "drm"});
    if (media.kind === "canvas") return described("screenshot", {fallback: true, reason: "canvas"});
    if (media.kind === "image" || media.kind === "background") {
      const info = classifySource(media.sourceUrl);
      if (info.kind === "credential" || !/^https?:/i.test(media.sourceUrl || "")) {
        return described("screenshot", {...carried, method: "screenshot", fallback: true, reason: info.kind === "credential" ? "credential-url" : "no-http-source"});
      }
      return described("download", {...carried, method: media.method === "srcset" ? "srcset" : "original", fallback: false});
    }
    if (media.kind === "video" || media.kind === "audio") {
      const info = classifySource(media.sourceUrl);
      if (info.kind === "credential") return described("screenshot", {...carried, method: "screenshot", fallback: true, reason: "credential-url"});
      if (info.direct) return described("download", {...carried, method: "original", fallback: false});
      if (info.manifest) return described("manifest", {...carried, method: "manifest", manifestUrl: media.sourceUrl, fallback: false});
      const recovered = [];
      for (const url of networkFiles || []) pushCandidate(recovered, url, pageUrl, {width: 0, density: 1, via: "network"});
      const file = bestCandidate(recovered.filter(item => classifySource(item.url).direct && !isPlaceholder(item.url)));
      const unresolved = info.kind === "blob" || media.mse || !media.sourceUrl;
      if (unresolved && file) {
        return described("download", {method: "original", sourceUrl: file.url, fallbackUrl: file.fallbackUrl, resolution: file.resolution, rule: file.rule, fallback: false, reason: "network"});
      }
      const manifest = (manifests || []).find(url => classifySource(url).manifest);
      if (unresolved && manifest) return described("manifest", {method: "manifest", manifestUrl: manifest, fallback: false});
      if (unresolved && knownVideoSite(pageUrl)) return described("page", {method: "manifest", pageUrl, fallback: false, reason: "site-ytdlp"});
      if (info.kind === "blob" || media.mse) return described("record", {method: "record", fallback: true, reason: "blob-no-manifest"});
      if (/^https?:/i.test(media.sourceUrl || "")) return described("download", {...carried, method: "original", fallback: false});
      return described("screenshot", {...carried, method: "screenshot", fallback: true, reason: "no-http-source"});
    }
    return described("screenshot", {fallback: true, reason: "unsupported"});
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
    upgradeUrl,
    chooseImage,
    chooseVideo,
    bestStreamVariant,
    networkMedia,
    swipeContext,
    knownVideoSite,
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
