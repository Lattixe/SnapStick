import base64
import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.browser_host import decode_capture, read_message, MAX_MESSAGE
from src.core.browser_bridge import validate_capture_path


class BrowserHostTests(unittest.TestCase):
    def png(self, format="PNG"):
        out = io.BytesIO()
        Image.new("RGB", (30, 100), "red").save(out, format)
        return out.getvalue()

    def test_valid_png(self):
        png = self.png()
        self.assertEqual(decode_capture({"type": "capture", "png": base64.b64encode(png).decode()}), png)

    def test_reject_non_png_and_invalid_base64(self):
        for data in ["not base64!", base64.b64encode(self.png("JPEG")).decode()]:
            with self.assertRaises(Exception):
                decode_capture({"type": "capture", "png": data})

    def test_reject_unknown_request(self):
        with self.assertRaises(ValueError):
            decode_capture({"type": "execute"})

    def test_framing_and_truncation(self):
        data = json.dumps({"type": "capture"}).encode()
        self.assertEqual(read_message(io.BytesIO(struct.pack("<I", len(data)) + data)), {"type": "capture"})
        for data in [b"", b"\x01", struct.pack("<I", 20) + b"{}", struct.pack("<I", MAX_MESSAGE + 1)]:
            with self.assertRaises(ValueError):
                read_message(io.BytesIO(data))

    def test_only_owned_temp_png_paths(self):
        for prefix, allowed in [("snapstick_web_", True), ("other_", False)]:
            with tempfile.NamedTemporaryFile(prefix=prefix, suffix=".png", delete=False) as output:
                output.write(self.png())
                path = Path(output.name)
            try:
                if allowed:
                    self.assertEqual(validate_capture_path(str(path)), path.resolve())
                else:
                    with self.assertRaises(ValueError):
                        validate_capture_path(str(path))
            finally:
                path.unlink()


if __name__ == "__main__":
    unittest.main()
