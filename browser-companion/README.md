# SnapStick Browser Companion (preview)

Save a photo’s delivered file without resizing, or capture its entire rendered page rectangle even when the bottom is below the viewport. This companion downloads files independently; it does not require the Windows app or import into its history.

## Install in Chrome / Edge

1. Keep this `browser-companion` folder on your computer.
2. Open `chrome://extensions` (Edge: `edge://extensions`), enable Developer mode, choose **Load unpacked**, and select this folder.
3. Review the permissions yourself before installing. Pin SnapStick’s toolbar button.

**Permission notice:** Chrome requires the broad `debugger` permission for beyond-viewport screenshots and does not allow it to be optional. This extension attaches only to the clicked photo’s tab for one screenshot and detaches before showing Save As, including on errors. Chrome shows a debugging banner. Do not install if you are uncomfortable with that permission. `activeTab`/`scripting` enable the click picker only after you invoke the toolbar; `downloads` saves files; session storage holds download status. There are no host permissions, telemetry, cookie reading, login changes, request interception, or external uploads.

## Use

1. Visit the page and ensure the image is loaded.
2. Click the SnapStick toolbar button, then **Save delivered image file**.
3. Click the photo itself. This suppresses ordinary page-click handling and asks Chrome to download the actual image’s `currentSrc` (or a single CSS background URL). Choose a destination in Save As.
4. If the site denies that download, try **Capture full rendered image** instead. Close DevTools first. Click the image again. The PNG includes the offscreen portion of its page rectangle; its filename records the actual output pixel dimensions.
5. Open the toolbar again or Chrome Downloads to check completion. Escape cancels the picker. Dismiss closes its result notice.

For the Companion Archive example, start with the delivered-file mode on the portrait. An available page preview is not evidence that a larger paid/export original is available. This companion never changes image URL parameters, probes hidden assets, removes watermarks, or bypasses login/payment/screenshot policies.

## What “full resolution” means

- **Delivered file:** downloads the exact URL currently used by the page without re-encoding. It preserves the returned file format and bytes, but the site can supply only a compressed/downsized preview. A new request can expire, require authentication/referrer handling, or return an error. Check the downloaded file, not just the download-start notification.
- **Rendered screenshot:** a lossless PNG of the page’s rendered rectangle, with actual PNG dimensions reported. It is not the source file and does not invent missing detail. It preserves CSS effects, object-fit cropping, and anything overlapping the rectangle. It is not guaranteed to match the publisher’s original pixels or colors.

## Known limits

- Only top-level HTTP(S) pages; no iframe selection, video, DRM, browser/system pages, hidden originals or access-control bypasses.
- Video, multi-item drag, and the local swipe folder are the main `browser-extension` (desktop `Shift+Alt+-`, browser fallback `Alt+Shift+0`), not this companion. See the repository README.
- Only loaded `<img>` elements, single-URL CSS backgrounds, and (screenshot mode) canvases are selected. CSS image sets and shadow-DOM images are not supported.
- Screenshots reject fixed/sticky, transformed, masked, or ancestor-clipped images rather than label partial output complete. Normal page scrolling/offscreen height is supported by Chrome’s capture API.
- Moving/animated images and changing page layouts can change between click and capture. Other content may overlap the selected rectangle. The extension does not alter the page to remove those effects.
- Maximum requested screenshot size is 16,384 physical pixels on either side and 64 megapixels. Browser GPU/memory limits can be lower.
- Blob downloads depend on the originating page remaining open and the URL remaining valid. If they fail, use the screenshot option.
- Closing a tab, opening DevTools, refusing a download, or enterprise screenshot restrictions can interrupt capture. Failures are reported; they are never bypassed.
- Isolated Windows Chromium tests verified image selection, unchanged delivered URLs, Escape cancellation, and the entire tall-image rectangle at 1x, 1.25x and 2x device pixel density. Pixel checks confirmed both the blue top and orange bottom. The browser companion is still a preview: extension installation, its permission prompts, and native browser Save As need confirmation and testing in the everyday Chrome/Edge profile.

## Verification

Run `npm test` in this folder (Node 18+; no package install needed). Tests cover URL preservation, protocol/credential rejection, dimensions/size limits, source download flow, screenshot attachment lifecycle, failure cleanup, restricted pages and completion/cancellation status.

For browser QA, serve `tests/fixture.html` with a local HTTP server, open it in Chrome/Edge and use the toolbar. Verify:
- The original file downloads as SVG, without being converted to PNG.
- The tall photo screenshot includes both its blue top and orange bottom below the fold, with no SnapStick notice in the image.
- Escape and repeated picker activation cancel cleanly; source mode does not attach a debugger.
- Capture closes its debugger session before Save As. Cancel Save As, then capture again.
- Zoom/DPR, page scroll, DevTools already open, blocked downloads, page navigation and clipping errors are reported accurately.

API references: [Chrome debugger](https://developer.chrome.com/docs/extensions/reference/api/debugger), [Chrome downloads](https://developer.chrome.com/docs/extensions/reference/api/downloads), [optional-permission restrictions](https://developer.chrome.com/docs/extensions/reference/api/permissions).
