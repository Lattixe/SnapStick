export function sourceURL(value) {
  const url = new URL(value);
  if (!['http:', 'https:', 'data:', 'blob:'].includes(url.protocol)) throw new Error('Unsupported image URL.');
  if (url.username || url.password) throw new Error('URLs containing credentials are not supported.');
  if (url.protocol === 'data:' && !/^data:image\//i.test(value)) throw new Error('Not an image data URL.');
  return value;
}
export function captureClip(rect, dpr = 1) {
  if (!rect || ![rect.x, rect.y, rect.width, rect.height, dpr].every(Number.isFinite)) throw new Error('Invalid image bounds.');
  if (rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0 || dpr <= 0) throw new Error('Image must lie within the page.');
  if (rect.width * dpr > 16384 || rect.height * dpr > 16384 || rect.width * rect.height * dpr * dpr > 64_000_000) throw new Error('Image region is too large (maximum 16,384 px per side / 64 megapixels). Save the delivered file instead.');
  // CDP clip scale is independent of window.devicePixelRatio. Preserve the
  // displayed device-pixel density rather than silently reducing to CSS pixels.
  return {...rect, scale: dpr};
}
export function pngDimensions(base64) {
  const bytes = Uint8Array.from(atob(base64.slice(0, 44)), c => c.charCodeAt(0));
  if (bytes.length < 24 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) throw new Error('Chrome did not return a PNG.');
  const view = new DataView(bytes.buffer);
  return {width: view.getUint32(16), height: view.getUint32(20)};
}
