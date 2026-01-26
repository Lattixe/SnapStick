# Set DPI awareness before any other imports
import ctypes
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # Per-monitor DPI aware
except Exception:
    pass

import sys
from PyQt6.QtWidgets import QApplication
from PyQt6.QtCore import Qt

from datetime import datetime

from src.core import HotkeyManager, ScreenshotManager, AutoStartManager
from src.ui import RegionSelector, StickyOverlayManager, TrayManager, HistoryPanel
from src.utils import get_virtual_desktop_geometry


class SnapStick:
    def __init__(self):
        self.app = QApplication(sys.argv)
        self.app.setQuitOnLastWindowClosed(False)
        self.app.setApplicationName("SnapStick")

        self.screenshot_manager = ScreenshotManager()
        self.overlay_manager = StickyOverlayManager()
        self.hotkey_manager = HotkeyManager()
        self.tray_manager = TrayManager(self)
        self.history_panel = HistoryPanel()

        self.region_selector = None

        self._connect_signals()

    def _connect_signals(self):
        self.hotkey_manager.screenshot_triggered.connect(self._on_screenshot_triggered)
        self.hotkey_manager.history_triggered.connect(self._on_history_triggered)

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
            # Auto-copy to clipboard immediately
            clipboard = QApplication.clipboard()
            clipboard.setImage(pixmap.toImage())

            # Add to sticky overlay
            self.overlay_manager.add_screenshot(pixmap, temp_path)

            # Add to history
            timestamp = datetime.now().strftime("%I:%M %p")
            self.history_panel.add_screenshot(pixmap, temp_path, timestamp)

    def _on_selection_cancelled(self):
        self.region_selector = None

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
