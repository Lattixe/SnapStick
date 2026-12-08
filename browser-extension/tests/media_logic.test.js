import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";

const require = createRequire(import.meta.url);
const M = require("../media_logic.js");
const html = fs.readFileSync(new URL("./fixtures/media-page.html", import.meta.url), "utf8");
const BASE = "https://news.example/story/";

function makeEl(tag, raw) {
  const attrs = {};
  const attr = /([:@A-Za-z0-9_-]+)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = attr.exec(raw))) attrs[match[1].toLowerCase()] = match[2]
    .replaceAll("&quot;", "\"")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<");
  const rect = (attrs["data-rect"] || "").split(",").map(Number);
  const el = {
    _fake: true,
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: attrs.id || "",
    attrs,
    children: [],
    parentElement: null,
    src: attrs.src || "",
    srcset: attrs.srcset || "",
    currentSrc: attrs.src || "",
    poster: attrs.poster || "",
    pointerEvents: attrs["data-pointer-events"] || "auto",
    backgroundImage: attrs["data-background"] || "",
    mse: attrs["data-mse"] === "true",
    mediaKeys: attrs["data-drm"] === "true",
    naturalWidth: attrs.src || attrs.srcset ? 10 : 0,
    naturalHeight: attrs.src || attrs.srcset ? 10 : 0,
    videoWidth: tag.toUpperCase() === "VIDEO" ? 320 : 0,
    videoHeight: tag.toUpperCase() === "VIDEO" ? 180 : 0,
    duration: tag.toUpperCase() === "VIDEO" ? 6 : undefined,
    dataset: {
      mse: attrs["data-mse"],
      drm: attrs["data-drm"]
    },
    getAttribute(name) { return attrs[name.toLowerCase()] || ""; },
    getBoundingClientRect() {
      if (rect.length !== 4 || rect.some(value => !Number.isFinite(value))) return {x: 0, y: 0, width: 0, height: 0};
      return {x: rect[0], y: rect[1], width: rect[2], height: rect[3], left: rect[0], top: rect[1]};
    },
    querySelectorAll(selector) {
      const want = selector.toLowerCase();
      const out = [];
      const visit = node => {
        for (const child of node.children) {
          if (child.tagName.toLowerCase() === want) out.push(child);
          visit(child);
        }
      };
      visit(el);
      return out;
    }
  };
  return el;
}

function parseFixture(source) {
  const root = {tagName: "DOCUMENT", children: [], _fake: true};
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([A-Za-z0-9]+)>|<([A-Za-z0-9]+)([^>]*?)(\/?)>/g;
  const voidTags = new Set(["IMG", "SOURCE", "META", "BR", "LINK"]);
  let match;
  while ((match = re.exec(source))) {
    if (match[0].startsWith("<!--")) continue;
    if (match[1]) {
      const name = match[1].toUpperCase();
      while (stack.length > 1 && stack.at(-1).tagName !== name) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = makeEl(match[2], match[3] || "");
    const parent = stack.at(-1);
    parent.children.push(el);
    el.parentElement = parent.tagName === "DOCUMENT" ? null : parent;
    if (!match[4] && !voidTags.has(el.tagName)) stack.push(el);
  }
  return root;
}

function flatten(node, out = []) {
  for (const child of node.children || []) {
    out.push(child);
    flatten(child, out);
  }
  return out;
}

function contains(rect, x, y) {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}

function browserStack(root, x, y) {
  return flatten(root).filter(el => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && contains(rect, x, y) && (el.pointerEvents || "auto") !== "none";
  }).reverse();
}

const doc = parseFixture(html);
const body = flatten(doc).find(el => el.tagName === "BODY");

test("blocked right-click still selects the image under the overlay", () => {
  assert.equal(body.attrs["data-contextmenu"], "blocked");
  assert.match(html, /oncontextmenu="return false"/);
  let pageSaw = false;
  const event = {
    defaultPrevented: false,
    stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; }
  };
  M.absorbContextMenu(event);
  if (!event.stopped) pageSaw = true;
  assert.equal(pageSaw, false);
  assert.equal(event.defaultPrevented, true);
  const found = M.findMedia(browserStack(doc, 80, 90), 80, 90, BASE);
  assert.equal(found.el.id, "under");
  assert.equal(found.media.sourceUrl, "https://news.example/story/high.jpg");
});

test("overlay div does not hide the photo, and pointer-events none still hits it", () => {
  const overlay = M.findMedia(browserStack(doc, 100, 100), 100, 100, BASE);
  assert.equal(overlay.el.id, "under");
  const painted = M.findMedia(browserStack(doc, 40, 740), 40, 740, BASE);
  assert.equal(painted.el.id, "pe-img");
  assert.equal(painted.media.sourceUrl, "https://cdn.example/painted.png");
});

test("background-image and highest srcset URL are kept exactly", () => {
  const background = M.findMedia(browserStack(doc, 40, 300), 40, 300, BASE);
  assert.equal(background.media.kind, "background");
  assert.equal(background.media.sourceUrl, "https://news.example/story/hero.jpg");
  const photo = M.readMedia(flatten(doc).find(el => el.id === "srcset"), BASE);
  assert.equal(photo.sourceUrl, "https://news.example/story/big.jpg");
  const signed = "https://cdn.example/signed.jpg?sig=a%2Bb";
  assert.equal(M.bestFromSrcset([`${signed} 2400w, tiny.jpg 100w`], BASE), signed);
  assert.equal(M.bestBackgroundUrl('image-set(url("small.jpg") 1x, url("sharp.jpg") 2x)', BASE), "https://news.example/story/sharp.jpg");
});

test("blob MSE video records unless a manifest URL was observed", () => {
  const video = M.readMedia(flatten(doc).find(el => el.id === "blob"), BASE);
  assert.equal(video.kind, "video");
  assert.equal(M.classifySource(video.sourceUrl).kind, "blob");
  assert.equal(M.planDelivery(video, []).mode, "record");
  assert.equal(M.planDelivery(video, []).fallback, true);
  const manifest = "https://cdn.example/ads/master.m3u8";
  const planned = M.planDelivery(video, M.manifestsFromResourceNames([
    "https://cdn.example/pixel.gif",
    manifest
  ]));
  assert.equal(planned.mode, "manifest");
  assert.equal(planned.manifestUrl, manifest);
  assert.equal(planned.method, "manifest");
  assert.equal(planned.fallback, false);
  assert.equal(M.planDelivery({...video, mediaKeys: true, drm: true}, [manifest]).mode, "visible-only");
  assert.equal(M.rememberMediaUrl("https://user:pw@cdn.example/a.m3u8"), null);
  assert.equal(M.planDelivery({kind: "video", sourceUrl: "https://cdn.example/spot.mp4", drm: false}).mode, "download");
});

test("a drag region collects every media item inside it", () => {
  const found = M.mediaInRect(flatten(doc), {x: 0, y: 880, width: 250, height: 140}, BASE);
  assert.deepEqual(found.map(item => item.id), ["a", "b"]);
  assert.deepEqual(found.map(item => item.media.sourceUrl), [
    "https://cdn.example/a.png",
    "https://cdn.example/b.png"
  ]);
});

test("click, shift-drag, and backspace drop accidental picks before enter saves", () => {
  const region = M.mediaInRect(flatten(doc), {x: 0, y: 880, width: 520, height: 360}, BASE);
  assert.deepEqual(region.map(item => item.id), ["a", "b", "c"]);
  let state = M.addItems(M.createSelection(), region);
  assert.deepEqual(state.items.map((item, index) => M.badgeText(index)), ["✓ 1", "✓ 2", "✓ 3"]);

  state = M.toggleSelection(state, "b", null);
  assert.deepEqual(state.items.map(item => item.id), ["a", "c"]);

  const cut = M.mediaInRect(flatten(doc), {x: 0, y: 880, width: 120, height: 100}, BASE);
  assert.deepEqual(cut.map(item => item.id), ["a"]);
  state = M.applyDrag(state, cut, true);
  assert.deepEqual(state.items.map(item => item.id), ["c"]);

  state = M.backspaceSelection(state);
  assert.deepEqual(state.items, []);

  state = M.addItems(state, region.filter(item => item.id !== "b"));
  assert.equal(M.keyIntent({key: "Backspace"}, ""), "backspace");
  assert.equal(M.keyIntent({key: "Backspace"}, "look"), "edit-note");
  assert.equal(M.keyIntent({key: "Enter"}, ""), "commit");
  assert.equal(M.keyIntent({key: "Escape"}, "look"), "cancel");

  const saved = M.commitSelection(state, "", null);
  assert.equal(saved.committed.note, "");
  assert.deepEqual(saved.committed.items.map(item => item.id), ["a", "c"]);

  const noted = M.commitSelection(state, "  ugc hook  ", null);
  assert.equal(noted.committed.note, "ugc hook");

  const cancelled = M.cancelSelection(state);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.committed, null);
  assert.deepEqual(cancelled.items, []);

  const hoverOnly = M.commitSelection(M.createSelection(), "", region[0]);
  assert.equal(hoverOnly.committed.items[0].id, "a");
  assert.equal(M.shouldSaveOnHotkeyRelease(1000, {type: "keyup", key: "0", shift: true, alt: true}, 1200), false);
  assert.equal(M.shouldSaveOnHotkeyRelease(1000, {type: "keyup", key: "0", shift: true, alt: true}, 1600), true);
  assert.equal(M.shouldSaveOnHotkeyRelease(1000, {type: "keyup", key: "-", shift: true, alt: true}, 1600), false);
  assert.equal(M.shouldSaveOnHotkeyRelease(1000, {type: "keyup", key: "_", shift: true, alt: true}, 1600), false);
  assert.equal(M.shouldSaveOnHotkeyRelease(1000, {type: "keyup", key: "=", shift: true, alt: true}, 1600), false);
});

test("srcset, picture, lazy attrs, and CDN rules pick the highest file", () => {
  const photo = M.readMedia(flatten(doc).find(el => el.id === "srcset"), BASE);
  assert.equal(photo.method, "srcset");
  assert.equal(photo.resolution, "2400w");

  const picture = makeEl("picture", "");
  const source = makeEl("source", 'srcset="https://cdn.example/small.jpg 400w, https://cdn.example/large.jpg 2000w"');
  const img = makeEl("img", 'src="https://cdn.example/fallback.jpg" data-src="https://cdn.example/lazy.jpg"');
  picture.children = [source, img];
  source.parentElement = picture;
  img.parentElement = picture;
  const picked = M.chooseImage(img, BASE);
  assert.equal(picked.url, "https://cdn.example/large.jpg");
  assert.equal(picked.method, "srcset");

  const lazy = makeEl("img", 'src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-original="https://cdn.example/full.jpg"');
  assert.equal(M.chooseImage(lazy, BASE).url, "https://cdn.example/full.jpg");
  assert.equal(M.chooseImage(lazy, BASE).method, "original");

  assert.equal(
    M.upgradeUrl("https://pbs.twimg.com/media/abc.jpg?format=jpg&name=small").url,
    "https://pbs.twimg.com/media/abc.jpg?format=jpg&name=orig"
  );
  assert.equal(M.upgradeUrl("https://pbs.twimg.com/media/abc.jpg?format=jpg&name=small").rule, "twitter");
  assert.equal(
    M.upgradeUrl("https://i.pinimg.com/236x/aa/bb/cc.jpg").url,
    "https://i.pinimg.com/originals/aa/bb/cc.jpg"
  );
  assert.equal(
    M.upgradeUrl("https://cdn.shopify.com/s/files/1/a/b/products/shoe_800x600.jpg").url,
    "https://cdn.shopify.com/s/files/1/a/b/products/shoe.jpg"
  );
  assert.equal(
    M.upgradeUrl("https://res.cloudinary.com/demo/image/upload/c_fill,w_400,h_300/v1/sample.jpg").url,
    "https://res.cloudinary.com/demo/image/upload/v1/sample.jpg"
  );
  const signedImgix = "https://demo.imgix.net/photo.jpg?w=200&s=abc";
  assert.equal(M.upgradeUrl(signedImgix).url, signedImgix);
  assert.equal(
    M.upgradeUrl("https://demo.imgix.net/photo.jpg?w=200&h=100&fit=crop").url,
    "https://demo.imgix.net/photo.jpg"
  );
  assert.equal(
    M.upgradeUrl("https://scontent.cdninstagram.com/v/t51/photo.jpg?stp=dst-jpg_e35_s640x640&_nc_ht=scontent").url,
    "https://scontent.cdninstagram.com/v/t51/photo.jpg?_nc_ht=scontent"
  );
});

test("video source, manifest bitrate, site fallback, and screenshot flag", () => {
  const video = makeEl("video", 'src="blob:https://ads.example/id"');
  const low = makeEl("source", 'src="https://cdn.example/clip_720p.mp4"');
  const high = makeEl("source", 'src="https://cdn.example/clip_1080p.mp4"');
  video.children = [low, high];
  const chosen = M.chooseVideo(video, BASE);
  assert.equal(chosen.url, "https://cdn.example/clip_1080p.mp4");
  assert.equal(M.planDelivery({kind: "video", sourceUrl: chosen.url, drm: false, method: chosen.method}, []).mode, "download");

  const playlist = [
    "#EXTM3U",
    "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360",
    "low.m3u8",
    "#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080",
    "high.m3u8"
  ].join("\n");
  const variant = M.bestStreamVariant(playlist, "https://cdn.example/master.m3u8");
  assert.equal(variant.bandwidth, 5000000);
  assert.equal(variant.resolution, "1920x1080");
  assert.equal(variant.url, "https://cdn.example/high.m3u8");
  const dash = '<MPD><Representation bandwidth="1000" width="640" height="360"><BaseURL>low.mp4</BaseURL></Representation><Representation bandwidth="8000" width="1920" height="1080"><BaseURL>high.mp4</BaseURL></Representation></MPD>';
  assert.equal(M.bestStreamVariant(dash, "https://cdn.example/manifest.mpd").url, "https://cdn.example/high.mp4");

  const fromNetwork = M.planDelivery(
    {kind: "video", sourceUrl: "blob:https://ads.example/id", mse: true, drm: false},
    [],
    "https://news.example/story",
    ["https://cdn.example/spot_1080p.mp4"]
  );
  assert.equal(fromNetwork.mode, "download");
  assert.equal(fromNetwork.sourceUrl, "https://cdn.example/spot_1080p.mp4");
  assert.equal(fromNetwork.method, "original");
  assert.equal(fromNetwork.fallback, false);

  const youtube = M.planDelivery(
    {kind: "video", sourceUrl: "blob:https://www.youtube.com/id", mse: true, drm: false},
    [],
    "https://www.youtube.com/watch?v=abc"
  );
  assert.equal(youtube.mode, "page");
  assert.equal(youtube.method, "manifest");
  assert.equal(youtube.fallback, false);

  const canvas = makeEl("canvas", 'data-rect="0,0,40,40"');
  canvas.width = 40;
  canvas.height = 40;
  const shot = M.planDelivery(M.readMedia(canvas, BASE), []);
  assert.equal(shot.mode, "screenshot");
  assert.equal(shot.method, "screenshot");
  assert.equal(shot.fallback, true);
  assert.equal(shot.reason, "canvas");
});

test("swipe context keeps the post copy, headline, CTA, and advertiser", () => {
  const context = M.swipeContext({
    pageUrl: "https://x.com/acme/status/1",
    title: "Post",
    metas: {
      "og:title": "Summer sale",
      "og:description": "Half off the new shoe",
      "og:site_name": "Acme"
    },
    headings: ["Ignored heading"],
    buttons: ["Reply", "Shop now"],
    nearby: "A longer caption that should not replace the description"
  });
  assert.equal(context.pageUrl, "https://x.com/acme/status/1");
  assert.equal(context.headline, "Summer sale");
  assert.equal(context.copy, "Half off the new shoe");
  assert.equal(context.cta, "Shop now");
  assert.equal(context.advertiser, "Acme");
});
