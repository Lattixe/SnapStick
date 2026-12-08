"""Headless export regression tests: QT_QPA_PLATFORM=offscreen python -m unittest discover -s tests."""
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from PIL import Image, PngImagePlugin
from PyQt6.QtGui import QPixmap
from PyQt6.QtWidgets import QApplication, QFileDialog
from src.utils.image_export import save_capture, save_capture_as


def load_ui_module(filename):
    # Avoid src.ui's eager Windows tray/autostart imports on Linux test hosts.
    path = Path(__file__).resolve().parents[1] / "src" / "ui" / filename
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.source = Path(self.directory.name) / "capture.png"
        self.target = Path(self.directory.name) / "saved.png"
        image = Image.new("RGBA", (960, 720), (10, 20, 30, 140))
        metadata = PngImagePlugin.PngInfo()
        metadata.add_text("test", "preserve original metadata and bytes")
        image.save(self.source, pnginfo=metadata)
        self.pixmap = QPixmap(str(self.source))

    def test_original_is_byte_identical(self):
        save_capture(self.pixmap, str(self.source), str(self.target))
        self.assertEqual(self.target.read_bytes(), self.source.read_bytes())
        with Image.open(self.target) as image:
            self.assertEqual(image.size, (960, 720))

    def test_missing_temp_uses_full_resolution_not_thumbnail(self):
        self.source.unlink()
        save_capture(self.pixmap, str(self.source), str(self.target))
        with Image.open(self.target) as image:
            self.assertEqual(image.size, (960, 720))
            self.assertEqual(image.convert("RGBA").getpixel((100, 100)),
                             self.pixmap.toImage().pixelColor(100, 100).getRgb())

    def test_same_path_is_safe(self):
        original = self.source.read_bytes()
        save_capture(self.pixmap, str(self.source), str(self.source))
        self.assertEqual(self.source.read_bytes(), original)

    def test_failed_encode_preserves_existing_destination(self):
        self.target.write_bytes(b"existing destination")
        self.source.unlink()
        with patch.object(QPixmap, "save", return_value=False):
            with self.assertRaises(OSError) as raised:
                save_capture(self.pixmap, str(self.source), str(self.target))
        self.assertEqual(self.target.read_bytes(), b"existing destination")
        self.assertEqual(list(self.target.parent.glob(self.target.name + ".*")), [])

    def test_missing_image_reports_error_without_touching_destination(self):
        self.target.write_bytes(b"existing destination")
        with self.assertRaises(OSError):
            save_capture(QPixmap(), None, str(self.target))
        self.assertEqual(self.target.read_bytes(), b"existing destination")

    def test_invalid_destination_reports_error(self):
        with self.assertRaises(OSError):
            save_capture(self.pixmap, str(self.source), str(self.target / "missing" / "file.png"))

    def test_cancel_does_not_write(self):
        with patch("src.utils.image_export.QFileDialog") as dialog, patch("src.utils.image_export.save_capture") as save:
            dialog.DialogCode.Accepted = QFileDialog.DialogCode.Accepted
            dialog.return_value.exec.return_value = QFileDialog.DialogCode.Rejected
            self.assertFalse(save_capture_as(None, self.pixmap, str(self.source)))
            save.assert_not_called()

    def test_dialog_rejects_misleading_extension(self):
        with patch("src.utils.image_export.QFileDialog") as dialog, patch("src.utils.image_export.save_capture") as save, patch("src.utils.image_export.QMessageBox.warning") as warning:
            dialog.DialogCode.Accepted = QFileDialog.DialogCode.Accepted
            dialog.return_value.exec.return_value = QFileDialog.DialogCode.Accepted
            dialog.return_value.selectedFiles.return_value = [str(self.target.with_suffix(".jpg"))]
            self.assertFalse(save_capture_as(None, self.pixmap, str(self.source)))
            save.assert_not_called()
            warning.assert_called_once()

    def test_dialog_success_preserves_original_bytes(self):
        with patch("src.utils.image_export.QFileDialog") as dialog:
            dialog.DialogCode.Accepted = QFileDialog.DialogCode.Accepted
            dialog.return_value.exec.return_value = QFileDialog.DialogCode.Accepted
            dialog.return_value.selectedFiles.return_value = [str(self.target)]
            self.assertTrue(save_capture_as(None, self.pixmap, str(self.source)))
            dialog.return_value.setDefaultSuffix.assert_called_once_with("png")
        self.assertEqual(self.target.read_bytes(), self.source.read_bytes())

    def test_dialog_surfaces_write_failure(self):
        with patch("src.utils.image_export.QFileDialog") as dialog, patch("src.utils.image_export.save_capture", side_effect=OSError("disk full")), patch("src.utils.image_export.QMessageBox.warning") as warning:
            dialog.DialogCode.Accepted = QFileDialog.DialogCode.Accepted
            dialog.return_value.exec.return_value = QFileDialog.DialogCode.Accepted
            dialog.return_value.selectedFiles.return_value = [str(self.target)]
            self.assertFalse(save_capture_as(None, self.pixmap, str(self.source)))
            self.assertIn("disk full", warning.call_args.args)

    def test_sticky_saves_original_and_pauses_auto_hide(self):
        module = load_ui_module("sticky_screenshot.py")
        sticky = module.StickyScreenshot(self.pixmap, str(self.source))
        self.addCleanup(sticky.close)
        def save(parent, pixmap, source):
            self.assertTrue(parent._modal_active)
            self.assertFalse(parent._auto_hide_timer.isActive())
            self.assertEqual(pixmap.size(), self.pixmap.size())
            self.assertEqual(source, str(self.source))
            parent._on_auto_hide_timeout()
            self.assertIsNone(parent._hide_animation)
        with patch.object(module, "save_capture_as", side_effect=save):
            sticky._save_as()
            sticky._save_as()
        self.assertFalse(sticky._modal_active)

    def test_history_only_saves_single_selected_original(self):
        module = load_ui_module("history_panel.py")
        panel = module.HistoryPanel()
        self.addCleanup(panel.close)
        panel.add_screenshot(self.pixmap, str(self.source), "12:00 PM")
        with patch.object(module, "save_capture_as") as save:
            panel._save_selected()
            save.assert_not_called()
            panel.cards[0].set_selected(True)
            panel._save_selected()
            save.assert_called_once_with(panel, self.pixmap, str(self.source))
            panel.add_screenshot(self.pixmap, str(self.source), "12:01 PM")
            panel.cards[0].set_selected(True)
            panel._save_selected()
            self.assertEqual(save.call_count, 1)
        self.assertFalse(panel._modal_active)


if __name__ == "__main__":
    unittest.main()
