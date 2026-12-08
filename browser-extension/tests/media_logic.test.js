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
  const manifest = "https://cdn.example/ads/master.m3u8";
  assert.deepEqual(M.planDelivery(video, M.manifestsFromResourceNames([
    "https://cdn.example/pixel.gif",
    manifest
  ])), {mode: "manifest", manifestUrl: manifest});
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
