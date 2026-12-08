// These functions execute in the extension's isolated world, never the site's JS world.
export async function preparePage(token) {
  const key = "__snapstick_" + token;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const style = document.createElement("style");
  style.textContent = `
    html, body, * { scroll-behavior: auto !important; scroll-snap-type: none !important; }
    * { caret-color: transparent !important; transition-duration: 0s !important; }
    ::-webkit-scrollbar { display: none !important; }
  `;
  const state = {x: scrollX, y: scrollY, style, timer: null, cancelled: false, revealHolds: []};
  const restore = () => {
    state.cancelled = true;
    clearTimeout(state.timer);
    for (const animation of state.revealHolds) animation.cancel();
    scrollTo({left: state.x, top: state.y, behavior: "instant"});
    style.remove();
    delete globalThis[key];
  };
  globalThis[key] = {restore};
  state.timer = setTimeout(restore, 45000); // Recovery if the worker/tab capture is interrupted.
  document.documentElement.append(style);
  try {
    await Promise.race([document.fonts.ready, delay(2000)]);
    const start = performance.now();
    let y = 0;
    let bottomPasses = 0;
    while (true) {
      if (state.cancelled) throw new Error("Capture cancelled.");
      const root = document.scrollingElement || document.documentElement;
      if (root.scrollHeight > 50000 || root.scrollWidth * root.scrollHeight > 80000000) {
        throw new Error("This page is too large for one image (50,000px / 80 megapixel limit).");
      }
      if (performance.now() - start > 15000) {
        throw new Error("This page keeps loading or is too long. Capture a shorter, finite page.");
      }
      scrollTo({left: 0, top: y, behavior: "instant"});
      await delay(130);
      if (scrollY + innerHeight >= root.scrollHeight - 2) {
        await delay(250);
        if (scrollY + innerHeight >= root.scrollHeight - 2 && ++bottomPasses >= 2) break;
      } else {
        bottomPasses = 0;
      }
      y += Math.max(200, innerHeight * 0.8);
    }
    await Promise.race([
      Promise.all(Array.from(document.images, img => img.decode().catch(() => {}))),
      delay(2000)
    ]);
    // A view/scroll timeline rewinds when we return to the top. Merely scrolling
    // through lazy content therefore leaves its reveal animations invisible.
    // Overlay their resolved visible endpoint without modifying the site's own
    // animations or inline styles. Cancelling these overlays restores the page.
    for (const animation of document.getAnimations()) {
      if (typeof ScrollTimeline === "undefined" || !(animation.timeline instanceof ScrollTimeline)) continue;
      const effect = animation.effect;
      if (!effect?.target || effect.getTiming().direction !== "normal") continue;
      const frames = effect.getKeyframes();
      const first = frames[0];
      const last = frames.at(-1);
      if (!first || !last || !(Number(first.opacity) < 0.5 && Number(last.opacity) >= 0.99)) continue;
      const visible = {...last, offset: 1, composite: "replace"};
      delete visible.computedOffset;
      const hold = new Animation(new KeyframeEffect(effect.target, [visible, visible], {
        duration: 1, fill: "both", pseudoElement: effect.pseudoElement
      }), document.timeline);
      state.revealHolds.push(hold);
      hold.pause();
      hold.currentTime = 1;
    }
    scrollTo({left: 0, top: 0, behavior: "instant"});
    await delay(300);
    return {url: location.href};
  } catch (error) {
    restore();
    throw error;
  }
}

export function restorePage(token) {
  globalThis["__snapstick_" + token]?.restore();
}

export function captureClip(metrics) {
  const size = metrics.cssContentSize;
  const width = Math.ceil(size?.width);
  const height = Math.ceil(size?.height);
  if (!(width > 0 && height > 0) || width > 30000 || height > 50000 || width * height > 80000000) {
    throw new Error("This page is too large for a full-resolution image (80 megapixel limit).");
  }
  return {x: 0, y: 0, width, height, scale: 1};
}
