"""Save grabbed media into a local swipe folder. No cookies and no DRM keys."""

from __future__ import annotations

import base64
import io
import json
import os
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

MAX_DOWNLOAD = 200 * 1024 * 1024
MAX_INLINE = 28 * 1024 * 1024
HTML_TYPES = ("text/html", "application/xhtml")


def default_swipe_root() -> Path:
    return Path.home() / "Pictures" / "SnapStick Swipe"


def configured_root() -> Path:
    candidates = []
    appdata = os.environ.get("APPDATA")
    if appdata:
        candidates.append(Path(appdata) / "SnapStick" / "config.json")
    candidates.append(Path.home() / ".config" / "SnapStick" / "config.json")
    for path in candidates:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        folder = data.get("swipe_folder") if isinstance(data, dict) else None
        if isinstance(folder, str) and folder.strip():
            return Path(folder).expanduser()
    return default_swipe_root()


def public_http_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url or "")
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise ValueError("Only http(s) media URLs can be downloaded.")
    if parts.username or parts.password:
        raise ValueError("URLs with credentials are not downloaded.")
    return url


def validate_swipe_png(value: str, root: Path) -> Path:
    path = Path(value).resolve(strict=True)
    base = root.resolve()
    if path.suffix.lower() != ".png" or base not in path.parents:
        raise ValueError("Swipe preview is outside the swipe folder.")
    if path.stat().st_size > 45 * 1024 * 1024:
        raise ValueError("Swipe preview exceeds the 45 MB limit.")
    return path


def _extension(url: str, content_type: str, default: str) -> str:
    path = urllib.parse.urlsplit(url or "").path.lower()
    for ext in (".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".mp4", ".webm", ".mov", ".m4v"):
        if path.endswith(ext):
            return ".jpg" if ext == ".jpeg" else ext
    mapping = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "image/svg+xml": ".svg",
        "video/mp4": ".mp4",
        "video/webm": ".webm",
    }
    kind = (content_type or "").split(";", 1)[0].strip().lower()
    return mapping.get(kind, default)


def http_get(url: str, referrer: str | None = None, timeout: int = 25) -> tuple[bytes, str]:
    public_http_url(url)
    headers = {"User-Agent": "SnapStick/1.0", "Accept": "*/*"}
    if referrer:
        try:
            headers["Referer"] = public_http_url(referrer)
        except ValueError:
            pass
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            content_type = response.headers.get("Content-Type", "")
            if any(content_type.lower().startswith(kind) for kind in HTML_TYPES):
                raise ValueError("Server returned a page instead of media.")
            chunks = []
            total = 0
            while True:
                chunk = response.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_DOWNLOAD:
                    raise ValueError("Media exceeds the 200 MB download limit.")
                chunks.append(chunk)
            return b"".join(chunks), content_type
    except urllib.error.URLError as error:
        raise ValueError(f"Download failed: {error.reason if hasattr(error, 'reason') else error}") from error


def _crop_png(png: bytes, rect: dict, scale: float) -> bytes | None:
    if not rect or scale <= 0:
        return None
    with Image.open(io.BytesIO(png)) as image:
        image.load()
        left = max(0, int(rect.get("x", 0) * scale))
        top = max(0, int(rect.get("y", 0) * scale))
        right = min(image.width, int((rect.get("x", 0) + rect.get("width", 0)) * scale))
        bottom = min(image.height, int((rect.get("y", 0) + rect.get("height", 0)) * scale))
        if right - left < 2 or bottom - top < 2:
            return None
        out = io.BytesIO()
        image.crop((left, top, right, bottom)).save(out, "PNG")
        return out.getvalue()


def _history_preview(data: bytes, media_path: Path) -> Path | None:
    """A PNG of the saved image itself, for the swipe history card."""
    try:
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            if image.format == "PNG":
                return media_path
            frame = image.convert("RGBA") if image.mode not in ("RGB", "RGBA") else image.copy()
            out = io.BytesIO()
            frame.save(out, "PNG")
            preview = media_path.with_name(media_path.stem + "-preview.png")
            preview.write_bytes(out.getvalue())
            return preview
    except Exception:
        return None


def _clip(value, limit: int) -> str:
    return str(value or "").replace("\x00", "").strip()[:limit]


def _decode_inline(value: str | None) -> bytes | None:
    if not value:
        return None
    raw = base64.b64decode(value, validate=True)
    if len(raw) > MAX_INLINE:
        raise ValueError("Inline media exceeds the 8 MB message limit.")
    return raw


def _run_manifest(url: str, directory: Path, stem: str, page_url: str, which, runner) -> Path | None:
    public_http_url(url)
    ytdlp = which("yt-dlp")
    ffmpeg = which("ffmpeg")
    if ytdlp:
        template = str(directory / f"{stem}-video.%(ext)s")
        command = [ytdlp, "--no-playlist", "--no-progress", "-o", template, url]
        if page_url.startswith("http://") or page_url.startswith("https://"):
            command[1:1] = ["--referer", page_url]
        result = runner(command)
        if result == 0:
            matches = sorted(directory.glob(f"{stem}-video.*"))
            media = [path for path in matches if path.suffix.lower() not in {".txt", ".json", ".part"}]
            if media:
                return media[0]
    if ffmpeg:
        dest = directory / f"{stem}-video.mp4"
        command = [ffmpeg, "-y", "-i", url, "-c", "copy", str(dest)]
        if page_url.startswith("http://") or page_url.startswith("https://"):
            command[1:1] = ["-referer", page_url]
        if runner(command) == 0 and dest.exists() and dest.stat().st_size > 0:
            return dest
    return None


def _domain(page_url: str) -> str:
    try:
        return urllib.parse.urlsplit(page_url).hostname or ""
    except ValueError:
        return ""


def save_batch(root: Path, batch: dict, *, opener=None, which=None, runner=None, now: datetime | None = None) -> dict:
    """Write screenshots, originals, and one index.jsonl line per item."""
    if not isinstance(batch, dict):
        raise ValueError("Unsupported request.")
    items = batch.get("items") or []
    if not isinstance(items, list) or len(items) > 40:
        raise ValueError("Choose between 1 and 40 media items.")
    moment = now or datetime.now(timezone.utc).astimezone()
    day = Path(root) / moment.strftime("%Y-%m-%d")
    day.mkdir(parents=True, exist_ok=True)
    opener = opener or http_get
    which = which or shutil.which
    if runner is None:
        def runner(command):
            completed = subprocess.run(command, check=False, capture_output=True, timeout=120)
            return completed.returncode

    screenshot = None
    raw_shot = batch.get("screenshotPng")
    if raw_shot:
        screenshot = base64.b64decode(raw_shot, validate=True)
        if screenshot[:8] != b"\x89PNG\r\n\x1a\n":
            raise ValueError("Element screenshot must be a PNG.")
    scale = float(batch.get("dpr") or 1)
    if screenshot and batch.get("innerWidth"):
        with Image.open(io.BytesIO(screenshot)) as image:
            if image.width and batch["innerWidth"]:
                scale = image.width / float(batch["innerWidth"])

    page_url = str(batch.get("pageUrl") or "")[:2000]
    title = str(batch.get("title") or "")[:300]
    note = str(batch.get("note") or "").strip()[:200]
    context = batch.get("context") if isinstance(batch.get("context"), dict) else {}
    stamp = moment.strftime("%H%M%S%f")[:9]
    entries = []
    errors = []
    previews = []

    for index, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            errors.append({"index": index, "error": "Bad item."})
            continue
        stem = f"{stamp}-{index:02d}"
        files = []
        delivery = item.get("delivery") or "screenshot"
        source_url = str(item.get("sourceUrl") or "")
        manifest_url = str(item.get("manifestUrl") or "")
        variant_url = str(item.get("variantUrl") or "")
        method = str(item.get("method") or "original")
        reason = str(item.get("reason") or "")
        drm = bool(item.get("drm")) or delivery == "visible-only"
        if drm:
            delivery = "visible-only"
            method = "screenshot"
        saved_source = False
        saved_bytes = None

        if not drm and delivery == "download" and (source_url or item.get("mediaBase64")):
            inline = None
            try:
                inline = _decode_inline(item.get("mediaBase64"))
            except ValueError as error:
                errors.append({"index": index, "error": str(error)})
            candidates = [source_url] if source_url else []
            fallback_url = str(item.get("fallbackUrl") or "")
            if fallback_url and fallback_url not in candidates:
                candidates.append(fallback_url)
            try:
                if inline is not None:
                    data, content_type, used = inline, item.get("mime") or "", source_url
                else:
                    data = content_type = used = None
                    last_error = None
                    for candidate in candidates:
                        try:
                            data, content_type = opener(candidate, page_url)
                            used = candidate
                            break
                        except Exception as error:
                            last_error = error
                    if data is None:
                        raise last_error or ValueError("No source URL.")
                ext = _extension(used or source_url, content_type, ".bin")
                media_path = day / f"{stem}-original{ext}"
                media_path.write_bytes(data)
                files.append(media_path.name)
                saved_source = True
                saved_bytes = data
                if used:
                    source_url = used
            except Exception as error:
                reason = reason or str(error)
                errors.append({"index": index, "error": str(error), "sourceUrl": source_url})

        if not drm and delivery in {"manifest", "page"} and not saved_source:
            target = variant_url or manifest_url or (str(item.get("pageUrl") or page_url) if delivery == "page" else "")
            saved = None
            if target:
                try:
                    saved = _run_manifest(target, day, stem, page_url, which, runner)
                except Exception as error:
                    errors.append({"index": index, "error": str(error), "manifestUrl": target})
                    reason = reason or str(error)
            if saved:
                files.append(saved.name)
                delivery = "manifest-file"
                method = "manifest"
                saved_source = True
            elif target:
                pointer = day / f"{stem}-manifest.txt"
                pointer.write_text(target + "\n", encoding="utf-8")
                files.append(pointer.name)
                delivery = "manifest-url"
                method = "manifest"
                saved_source = True
                reason = reason or "manifest-url-only"

        if not drm and delivery == "record" and not saved_source:
            try:
                raw = _decode_inline(item.get("recordingBase64"))
            except ValueError as error:
                raw = None
                errors.append({"index": index, "error": str(error)})
            if raw:
                ext = ".webm" if (item.get("recordingExt") or "webm").lower() != "mp4" else ".mp4"
                recording = day / f"{stem}-recording{ext}"
                recording.write_bytes(raw)
                files.append(recording.name)
                saved_source = True
                method = "record"
            else:
                reason = reason or "No recording bytes."
                errors.append({"index": index, "error": "No recording bytes; screenshot kept."})

        poster = str(item.get("posterUrl") or "")
        if poster and not drm and saved_source:
            try:
                public_http_url(poster)
                poster_bytes, poster_type = opener(poster, page_url)
                poster_path = day / f"{stem}-poster{_extension(poster, poster_type, '.jpg')}"
                poster_path.write_bytes(poster_bytes)
                files.append(poster_path.name)
            except Exception as error:
                errors.append({"index": index, "error": f"Poster skipped: {error}"})

        if saved_bytes is not None:
            preview = _history_preview(saved_bytes, day / files[0])
            if preview is not None and preview not in previews:
                if preview.name not in files:
                    files.append(preview.name)
                previews.append(preview)

        if not saved_source or method == "screenshot" or drm:
            method = "screenshot"
            fallback = True
            reason = reason or ("drm" if drm else "no-source-file")
            if screenshot and item.get("rect"):
                try:
                    cropped = _crop_png(screenshot, item["rect"], scale)
                except Exception as error:
                    cropped = None
                    errors.append({"index": index, "error": f"Screenshot crop failed: {error}"})
                if cropped:
                    shot = day / f"{stem}-shot.png"
                    shot.write_bytes(cropped)
                    files.append(shot.name)
                    previews.append(shot)
        else:
            fallback = False

        entry = {
            "pageUrl": page_url,
            "title": title,
            "domain": _domain(page_url),
            "timestamp": moment.isoformat(timespec="seconds"),
            "sourceUrl": source_url,
            "manifestUrl": manifest_url or variant_url,
            "kind": item.get("kind") or "",
            "width": item.get("width") or 0,
            "height": item.get("height") or 0,
            "duration": item.get("duration"),
            "files": files,
            "note": note,
            "delivery": delivery,
            "method": method,
            "resolution": _clip(item.get("resolution"), 40),
            "bitrate": item.get("bitrate"),
            "rule": _clip(item.get("rule"), 40),
            "headline": _clip(item.get("headline") or context.get("headline"), 200),
            "copy": _clip(item.get("copy") or context.get("copy"), 500),
            "cta": _clip(item.get("cta") or context.get("cta"), 80),
            "advertiser": _clip(item.get("advertiser") or context.get("advertiser"), 120),
            "fallback": fallback if saved_source else True,
            "fallbackReason": reason if method == "screenshot" or not saved_source else "",
            "drm": drm,
        }
        if saved_source and method != "screenshot":
            entry["fallback"] = False
        entries.append(entry)

    with (day / "index.jsonl").open("a", encoding="utf-8") as handle:
        for entry in entries:
            handle.write(json.dumps(entry, ensure_ascii=False) + "\n")

    return {
        "ok": True,
        "folder": str(day),
        "count": len(entries),
        "entries": entries,
        "errors": errors,
        "previews": [str(path) for path in previews],
        "screenshotFallbacks": sum(1 for entry in entries if entry.get("method") == "screenshot"),
    }
