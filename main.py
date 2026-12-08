# Set DPI awareness before any other imports
import ctypes
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # Per-monitor DPI aware
except Exception:
    pass

import sys
from PyQt6.QtWidgets import QApplication
from PyQt6.QtCore import Qt, QLockFile
from PyQt6.QtGui import QPixmap, QImageReader
from pathlib import Path
import tempfile

from datetime import datetime

from src.core import HotkeyManager, ScreenshotManager, AutoStartManager
from src.ui import RegionSelector, StickyOverlayManager, TrayManager, HistoryPanel
from src.utils import get_virtual_desktop_geometry
from src.core.browser_bridge import BrowserBridge, server_name


class SnapStick:
    def __init__(self):
        self.app = QApplication(sys.argv)
        self.app.setQuitOnLastWindowClosed(False)
        self.app.setApplicationName("SnapStick")
        self.instance_lock = QLockFile(str(Path(tempfile.gettempdir()) / (server_name() + ".lock")))
        self.instance_lock.setStaleLockTime(0)
        if not self.instance_lock.tryLock(0):
            raise SystemExit(0)

        self.screenshot_manager = ScreenshotManager()
        self.overlay_manager = StickyOverlayManager()
        self.hotkey_manager = HotkeyManager()
        self.tray_manager = TrayManager(self)
        self.history_panel = HistoryPanel()

        self.region_selector = None

        self._connect_signals()
        self.browser_bridge = BrowserBridge(self._import_browser_capture, self._import_swipe)

    def _connect_signals(self):
        self.hotkey_manager.screenshot_triggered.connect(self._on_screenshot_triggered)
        self.hotkey_manager.history_triggered.connect(self._on_history_triggered)
        self.hotkey_manager.media_grab_triggered.connect(self._on_media_grab)

    def _on_screenshot_triggered(self):
        if self.region_selector is not None:
            return

        virtual_geometry = get_virtual_desktop_geometry()
        self.region_selector = RegionSelector(virtual_geometry)
        self.region_selector.region_selected.connect(self._on_region_selected)
        self.region_selector.selection_cancelled.connect(self._on_selection_cancelled)
        self.region_selector.show()

    def _on_region_selected(self, rect):
        self.region_selector = None
        pixmap, temp_path = self.screenshot_manager.capture_region(rect)
        if pixmap is not None:
            self._present_screenshot(pixmap, temp_path)

    def _present_screenshot(self, pixmap, temp_path):
        QApplication.clipboard().setImage(pixmap.toImage())
        self.overlay_manager.add_screenshot(pixmap, temp_path)
        timestamp = datetime.now().strftime("%I:%M %p")
        self.history_panel.add_screenshot(pixmap, temp_path, timestamp)

    def _import_browser_capture(self, path):
        reader = QImageReader(path, b"png")
        size = reader.size()
        if not size.isValid() or size.width() * size.height() > 80_000_000:
            raise ValueError("Invalid or oversized browser screenshot.")
        # Qt's default 128 MB allocation cap is too small for long webpages.
        reader.setAllocationLimit(384)
        image = reader.read()
        if image.isNull():
            raise ValueError("Could not read the browser screenshot: " + reader.errorString())
        pixmap = QPixmap.fromImage(image)
        self.screenshot_manager.temp_files.append(path)
        self._present_screenshot(pixmap, path)

    def _on_selection_cancelled(self):
        self.region_selector = None

    def _on_media_grab(self):
        sent = self.browser_bridge.start_media_grab() if getattr(self, "browser_bridge", None) else 0
        if not sent:
            self.tray_manager.show_message(
                "SnapStick media grab",
                "Shift+Alt+- did not reach Brave or Chrome. Reload the SnapStick extension, or press Alt+Shift+0 on the page. Shift+Alt+= still opens history.",
            )

    def _import_swipe(self, paths, summary):
        shown = False
        for path in paths:
            reader = QImageReader(path, b"png")
            reader.setAllocationLimit(128)
            image = reader.read()
            if image.isNull():
                continue
            pixmap = QPixmap.fromImage(image)
            if not shown:
                QApplication.clipboard().setImage(pixmap.toImage())
                self.overlay_manager.add_screenshot(pixmap, path)
                shown = True
            timestamp = datetime.now().strftime("%I:%M %p")
            self.history_panel.add_screenshot(pixmap, path, timestamp)
        if summary:
            self.tray_manager.show_message("SnapStick", summary)

    def _on_history_triggered(self):
        self.history_panel.toggle_panel()

    def toggle_history(self):
        self.history_panel.toggle_panel()

    def clear_all_screenshots(self):
        self.overlay_manager.clear_all()

    def take_screenshot(self):
        self._on_screenshot_triggered()

    def run(self):
        self.hotkey_manager.start()
        self.tray_manager.show()
        return self.app.exec()


def main():
    # Enable auto-start by default on first run
    if not AutoStartManager.is_enabled():
        AutoStartManager.enable()

    app = SnapStick()
    sys.exit(app.run())


if __name__ == "__main__":
    main()
