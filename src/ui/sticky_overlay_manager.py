from PyQt6.QtGui import QPixmap

from src.ui.sticky_screenshot import StickyScreenshot
from src.utils.screen_utils import get_primary_available_geometry


class StickyOverlayManager:
    MARGIN = 20
    GAP = 10

    def __init__(self):
        self.screenshots: list[StickyScreenshot] = []

    def add_screenshot(self, pixmap: QPixmap, temp_file_path: str):
        """Create and display a new sticky screenshot."""
        sticky = StickyScreenshot(pixmap, temp_file_path)
        sticky.closed.connect(self._on_screenshot_closed)
        sticky.auto_hidden.connect(self._on_screenshot_auto_hidden)
        self.screenshots.append(sticky)
        self._reposition_all()
        sticky.show()

    def _reposition_all(self):
        """Position screenshots horizontally from bottom-right, newest on right."""
        if not self.screenshots:
            return

        screen = get_primary_available_geometry()

        x = screen.right() - self.MARGIN
        y = screen.bottom() - self.MARGIN

        for screenshot in reversed(self.screenshots):
            width = screenshot.width()
            height = screenshot.height()

            x -= width
            screenshot.move(x, y - height)
            x -= self.GAP

    def _on_screenshot_closed(self, screenshot: StickyScreenshot):
        """Handle screenshot removal."""
        if screenshot in self.screenshots:
            self.screenshots.remove(screenshot)
        self._reposition_all()

    def _on_screenshot_auto_hidden(self, screenshot: StickyScreenshot):
        """Handle screenshot auto-hide (slides off to drawer)."""
        if screenshot in self.screenshots:
            self.screenshots.remove(screenshot)
        self._reposition_all()

    def clear_all(self):
        """Remove all screenshots."""
        for screenshot in self.screenshots[:]:
            screenshot.close()
            screenshot.deleteLater()
        self.screenshots.clear()

    def count(self) -> int:
        """Return number of active screenshots."""
        return len(self.screenshots)
