import base64
import io
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from PIL import Image

from src.core.swipe_store import configured_root, public_http_url, save_batch, validate_swipe_png


def png_bytes(width, height, color):
    out = io.BytesIO()
    Image.new("RGB", (width, height), color).save(out, "PNG")
    return out.getvalue()


class SwipeStoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.when = datetime(2026, 12, 8, 15, 4, 5)

    def test_direct_file_poster_screenshot_and_index(self):
        calls = []

        def opener(url, referrer):
            calls.append((url, referrer))
            if url.endswith(".mp4"):
                return b"mp4-bytes", "video/mp4"
            if url.endswith(".jpg"):
                return b"poster", "image/jpeg"
            raise AssertionError(url)

        shot = png_bytes(100, 40, "blue")
        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/landing",
            "title": "Spring spot",
            "note": "",
            "dpr": 1,
            "innerWidth": 100,
            "screenshotPng": base64.b64encode(shot).decode(),
            "items": [{
                "kind": "video",
                "sourceUrl": "https://cdn.example/spot.mp4",
                "posterUrl": "https://cdn.example/poster.jpg",
                "delivery": "download",
                "width": 1920,
                "height": 1080,
                "duration": 15,
                "rect": {"x": 0, "y": 0, "width": 50, "height": 40},
            }],
        }, opener=opener, now=self.when)

        day = self.root / "2026-12-08"
        self.assertEqual(result["count"], 1)
        names = set(result["entries"][0]["files"])
        self.assertNotIn("150405000-01-shot.png", names)
        self.assertIn("150405000-01-original.mp4", names)
        self.assertIn("150405000-01-poster.jpg", names)
        self.assertEqual((day / "150405000-01-original.mp4").read_bytes(), b"mp4-bytes")
        self.assertEqual(result["entries"][0]["method"], "original")
        self.assertFalse(result["entries"][0]["fallback"])
        self.assertEqual(result["screenshotFallbacks"], 0)
        line = json.loads((day / "index.jsonl").read_text(encoding="utf-8"))
        self.assertEqual(line["pageUrl"], "https://ads.example/landing")
        self.assertEqual(line["title"], "Spring spot")
        self.assertEqual(line["domain"], "ads.example")
        self.assertEqual(line["sourceUrl"], "https://cdn.example/spot.mp4")
        self.assertEqual(line["width"], 1920)
        self.assertEqual(line["height"], 1080)
        self.assertEqual(line["duration"], 15)
        self.assertEqual(line["note"], "")
        self.assertFalse(line["drm"])
        self.assertEqual(calls[0][1], "https://ads.example/landing")
        self.assertNotIn("Cookie", str(calls))

    def test_manifest_without_ffmpeg_writes_the_url_and_drm_stays_visible_only(self):
        def opener(url, referrer):
            raise AssertionError("DRM and manifest fallback must not download " + url)

        def which(name):
            return None

        commands = []
        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/watch",
            "title": "Watch",
            "note": "ugc",
            "items": [
                {
                    "kind": "video",
                    "sourceUrl": "blob:https://ads.example/id",
                    "delivery": "manifest",
                    "manifestUrl": "https://cdn.example/master.m3u8",
                    "width": 640,
                    "height": 360,
                    "duration": 6,
                },
                {
                    "kind": "video",
                    "sourceUrl": "https://cdn.example/widevine.mp4",
                    "delivery": "visible-only",
                    "drm": True,
                    "width": 100,
                    "height": 80,
                    "duration": 30,
                },
            ],
        }, opener=opener, which=which, runner=lambda command: commands.append(command) or 0, now=self.when)

        day = self.root / "2026-12-08"
        self.assertEqual((day / "150405000-01-manifest.txt").read_text(encoding="utf-8").strip(), "https://cdn.example/master.m3u8")
        self.assertEqual(result["entries"][0]["delivery"], "manifest-url")
        self.assertEqual(result["entries"][0]["note"], "ugc")
        self.assertEqual(result["entries"][1]["delivery"], "visible-only")
        self.assertTrue(result["entries"][1]["drm"])
        self.assertEqual(commands, [])
        self.assertFalse(any(path.suffix == ".mp4" for path in day.iterdir()))

    def test_yt_dlp_gets_the_manifest_without_cookie_flags(self):
        seen = []

        def which(name):
            return "/usr/bin/yt-dlp" if name == "yt-dlp" else None

        def runner(command):
            seen.append(command)
            dest = self.root / "2026-12-08" / "150405000-01-video.mp4"
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(b"merged")
            return 0

        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/watch",
            "title": "Watch",
            "items": [{
                "kind": "video",
                "delivery": "manifest",
                "manifestUrl": "https://cdn.example/master.m3u8",
                "sourceUrl": "blob:https://ads.example/id",
            }],
        }, which=which, runner=runner, now=self.when)

        self.assertIn("150405000-01-video.mp4", result["entries"][0]["files"])
        command = seen[0]
        self.assertEqual(command[0], "/usr/bin/yt-dlp")
        self.assertIn("--referer", command)
        self.assertNotIn("--cookies", command)
        self.assertNotIn("--cookies-from-browser", command)
        self.assertFalse(any("cookie" in part.lower() for part in command))

    def test_recording_bytes_and_rejected_secrets(self):
        raw = base64.b64encode(b"webm").decode()
        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/blob",
            "title": "Blob",
            "items": [{
                "kind": "video",
                "sourceUrl": "blob:https://ads.example/id",
                "delivery": "record",
                "recordingBase64": raw,
                "recordingExt": "webm",
                "duration": 2,
                "width": 320,
                "height": 180,
            }],
        }, now=self.when)
        day = self.root / "2026-12-08"
        self.assertEqual((day / "150405000-01-recording.webm").read_bytes(), b"webm")
        with self.assertRaises(ValueError):
            public_http_url("https://user:secret@cdn.example/a.mp4")
        with self.assertRaises(ValueError):
            public_http_url("file:///tmp/a.mp4")

    def test_preview_path_must_stay_inside_the_swipe_folder(self):
        day = self.root / "2026-12-08"
        day.mkdir()
        shot = day / "shot.png"
        shot.write_bytes(png_bytes(4, 4, "red"))
        self.assertEqual(validate_swipe_png(str(shot), self.root), shot.resolve())
        outside = Path(tempfile.mkdtemp()) / "other.png"
        self.addCleanup(lambda: outside.unlink(missing_ok=True))
        outside.write_bytes(png_bytes(4, 4, "red"))
        with self.assertRaises(ValueError):
            validate_swipe_png(str(outside), self.root)

    def test_saved_image_is_the_history_preview_and_context_is_kept(self):
        raw = io.BytesIO()
        Image.new("RGB", (8, 4), "red").save(raw, "JPEG")
        jpeg = raw.getvalue()

        def opener(url, referrer):
            return jpeg, "image/jpeg"

        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/landing",
            "title": "Shoe",
            "dpr": 1,
            "innerWidth": 100,
            "screenshotPng": base64.b64encode(png_bytes(100, 40, "blue")).decode(),
            "context": {
                "headline": "Summer sale",
                "copy": "Half off the new shoe",
                "cta": "Shop now",
                "advertiser": "Acme",
            },
            "items": [{
                "kind": "image",
                "sourceUrl": "https://cdn.example/hero.jpg",
                "delivery": "download",
                "method": "srcset",
                "resolution": "2400w",
                "rect": {"x": 0, "y": 0, "width": 50, "height": 40},
            }],
        }, opener=opener, now=self.when)

        entry = result["entries"][0]
        self.assertEqual(entry["method"], "srcset")
        self.assertEqual(entry["resolution"], "2400w")
        self.assertEqual(entry["headline"], "Summer sale")
        self.assertEqual(entry["copy"], "Half off the new shoe")
        self.assertEqual(entry["cta"], "Shop now")
        self.assertEqual(entry["advertiser"], "Acme")
        self.assertFalse(entry["fallback"])
        self.assertTrue(all("shot" not in name for name in entry["files"]))
        with Image.open(result["previews"][0]) as image:
            self.assertEqual(image.size, (8, 4))

    def test_missing_source_is_a_flagged_screenshot(self):
        def opener(url, referrer):
            raise ValueError("403")

        result = save_batch(self.root, {
            "pageUrl": "https://ads.example/landing",
            "title": "Gone",
            "dpr": 1,
            "innerWidth": 20,
            "screenshotPng": base64.b64encode(png_bytes(20, 10, "blue")).decode(),
            "items": [{
                "kind": "image",
                "sourceUrl": "https://cdn.example/gone.jpg",
                "delivery": "download",
                "method": "original",
                "rect": {"x": 0, "y": 0, "width": 20, "height": 10},
            }],
        }, opener=opener, now=self.when)

        entry = result["entries"][0]
        self.assertEqual(entry["method"], "screenshot")
        self.assertTrue(entry["fallback"])
        self.assertEqual(entry["sourceUrl"], "https://cdn.example/gone.jpg")
        self.assertIn("150405000-01-shot.png", entry["files"])
        self.assertEqual(result["screenshotFallbacks"], 1)

    def test_configured_folder_overrides_the_pictures_default(self):
        import os
        custom = self.root / "Swipe"
        snap = self.root / "SnapStick"
        snap.mkdir()
        (snap / "config.json").write_text(json.dumps({"swipe_folder": str(custom)}), encoding="utf-8")
        previous = os.environ.get("APPDATA")
        os.environ["APPDATA"] = str(self.root)
        try:
            self.assertEqual(configured_root(), custom)
        finally:
            if previous is None:
                os.environ.pop("APPDATA", None)
            else:
                os.environ["APPDATA"] = previous


if __name__ == "__main__":
    unittest.main()
