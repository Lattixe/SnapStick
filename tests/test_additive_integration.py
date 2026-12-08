"""Legacy capture regression tests for the additive Windows integration."""
import os
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
from PIL import Image
from PyQt6.QtCore import QRect
from PyQt6.QtGui import QPixmap
from PyQt6.QtWidgets import QApplication
from main import SnapStick

class ExistingCaptureFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.qt = QApplication.instance() or QApplication([])

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "original.png"
        Image.new("RGB", (640, 1400), (11, 22, 33)).save(self.path)
        self.pixmap = QPixmap(str(self.path))
        self.snapstick = SnapStick.__new__(SnapStick)
        self.snapstick.app = self.qt
        self.snapstick.screenshot_manager = Mock(temp_files=[])
        self.snapstick.overlay_manager = Mock()
        self.snapstick.history_panel = Mock()

    def assert_presented_full_image(self):
        overlay = self.snapstick.overlay_manager.add_screenshot.call_args.args
        history = self.snapstick.history_panel.add_screenshot.call_args.args
        self.assertEqual(overlay[0].size(), self.pixmap.size())
        self.assertEqual(history[0].size(), self.pixmap.size())
        self.assertEqual(overlay[1], str(self.path))
        self.assertEqual(history[1], str(self.path))
        image = self.qt.clipboard().image()
        self.assertEqual((image.width(), image.height()), (640, 1400))
        self.assertEqual(image.pixelColor(100, 100).getRgb()[:3], (11, 22, 33))

    def test_existing_region_capture_still_populates_clipboard_overlay_and_history(self):
        self.snapstick.region_selector = object()
        self.snapstick.screenshot_manager.capture_region.return_value = (self.pixmap, str(self.path))
        self.snapstick._on_region_selected(QRect(0, 0, 640, 1400))
        self.assertIsNone(self.snapstick.region_selector)
        self.assert_presented_full_image()

    def test_existing_browser_png_import_still_keeps_full_size_and_temp_tracking(self):
        self.snapstick._import_browser_capture(str(self.path))
        self.assertEqual(self.snapstick.screenshot_manager.temp_files, [str(self.path)])
        self.assert_presented_full_image()

if __name__ == "__main__":
    unittest.main()

