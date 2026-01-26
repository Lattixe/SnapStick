import os
import tempfile
import atexit
from datetime import datetime

import mss
from PIL import Image
from PyQt6.QtGui import QPixmap, QImage
from PyQt6.QtCore import QRect


class ScreenshotManager:
    def __init__(self):
        self.temp_files = []
        atexit.register(self._cleanup_temp_files)

    def capture_region(self, rect: QRect) -> tuple[QPixmap | None, str | None]:
        """Capture a screen region and return QPixmap and temp file path."""
        try:
            monitor = {
                "left": rect.x(),
                "top": rect.y(),
                "width": rect.width(),
                "height": rect.height()
            }

            with mss.mss() as sct:
                screenshot = sct.grab(monitor)

                img = Image.frombytes("RGB", screenshot.size,
                                      screenshot.bgra, "raw", "BGRX")

                temp_dir = tempfile.gettempdir()
                timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
                temp_path = os.path.join(temp_dir, f"snapstick_{timestamp}.png")
                img.save(temp_path, "PNG")
                self.temp_files.append(temp_path)

                img_data = img.tobytes("raw", "RGB")
                qimage = QImage(
                    img_data,
                    img.width,
                    img.height,
                    img.width * 3,
                    QImage.Format.Format_RGB888
                )
                qimage = qimage.copy()

                pixmap = QPixmap.fromImage(qimage)

                return pixmap, temp_path

        except Exception as e:
            print(f"Screenshot capture failed: {e}")
            return None, None

    def _cleanup_temp_files(self):
        """Clean up temporary screenshot files on exit."""
        for path in self.temp_files:
            try:
                if os.path.exists(path):
                    os.remove(path)
            except Exception:
                pass

    def remove_temp_file(self, path: str):
        """Remove a specific temp file."""
        try:
            if path in self.temp_files:
                self.temp_files.remove(path)
            if os.path.exists(path):
                os.remove(path)
        except Exception:
            pass
