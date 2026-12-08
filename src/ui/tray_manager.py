from PyQt6.QtWidgets import QSystemTrayIcon, QMenu, QApplication
from PyQt6.QtGui import QIcon, QPixmap, QPainter, QColor, QBrush, QPen, QAction
from PyQt6.QtCore import Qt

from src.core.autostart import AutoStartManager


# Module-level cached icon to avoid recreation
_cached_icon = None


def _get_default_icon() -> QIcon:
    """Get or create the screenshot selection bracket icon (cached)."""
    global _cached_icon
    if _cached_icon is not None:
        return _cached_icon

    pixmap = QPixmap(32, 32)
    pixmap.fill(Qt.GlobalColor.transparent)

    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)

    # Black rounded square background
    painter.setBrush(QBrush(QColor(20, 20, 20)))
    painter.setPen(Qt.PenStyle.NoPen)
    painter.drawRoundedRect(0, 0, 32, 32, 6, 6)

    # White corner brackets (screenshot selection style)
    bracket_pen = QPen(QColor(255, 255, 255))
    bracket_pen.setWidth(2)
    bracket_pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    painter.setPen(bracket_pen)

    bracket_len = 7
    margin = 6

    # Top-left bracket
    painter.drawLine(margin, margin, margin + bracket_len, margin)
    painter.drawLine(margin, margin, margin, margin + bracket_len)

    # Top-right bracket
    painter.drawLine(32 - margin, margin, 32 - margin - bracket_len, margin)
    painter.drawLine(32 - margin, margin, 32 - margin, margin + bracket_len)

    # Bottom-left bracket
    painter.drawLine(margin, 32 - margin, margin + bracket_len, 32 - margin)
    painter.drawLine(margin, 32 - margin, margin, 32 - margin - bracket_len)

    # Bottom-right bracket
    painter.drawLine(32 - margin, 32 - margin, 32 - margin - bracket_len, 32 - margin)
    painter.drawLine(32 - margin, 32 - margin, 32 - margin, 32 - margin - bracket_len)

    painter.end()

    _cached_icon = QIcon(pixmap)
    return _cached_icon


class TrayManager:
    def __init__(self, app):
        self.app = app
        self.tray_icon = QSystemTrayIcon()
        self.tray_icon.setIcon(_get_default_icon())
        self.tray_icon.setToolTip("SnapStick - Shift+Alt+Backspace captures, Shift+Alt+- grabs media, Shift+Alt+= is history")

        self._setup_menu()

        self.tray_icon.activated.connect(self._on_tray_activated)

    def _setup_menu(self):
        """Setup the context menu for the tray icon."""
        menu = QMenu()

        take_screenshot_action = menu.addAction("Take Screenshot")
        take_screenshot_action.triggered.connect(self._on_take_screenshot)

        history_action = menu.addAction("History")
        history_action.triggered.connect(self._on_history)

        clear_all_action = menu.addAction("Clear All")
        clear_all_action.triggered.connect(self._on_clear_all)

        menu.addSeparator()

        # Auto-start toggle
        self.autostart_action = menu.addAction("Start with Windows")
        self.autostart_action.setCheckable(True)
        self.autostart_action.setChecked(AutoStartManager.is_enabled())
        self.autostart_action.triggered.connect(self._on_toggle_autostart)

        menu.addSeparator()

        quit_action = menu.addAction("Quit")
        quit_action.triggered.connect(self._on_quit)

        self.tray_icon.setContextMenu(menu)

    def _on_tray_activated(self, reason):
        if reason == QSystemTrayIcon.ActivationReason.DoubleClick:
            self._on_take_screenshot()

    def _on_take_screenshot(self):
        self.app.take_screenshot()

    def _on_history(self):
        self.app.toggle_history()

    def _on_clear_all(self):
        self.app.clear_all_screenshots()

    def _on_toggle_autostart(self):
        new_state = AutoStartManager.toggle()
        self.autostart_action.setChecked(new_state)

    def _on_quit(self):
        QApplication.quit()

    def show(self):
        self.tray_icon.show()

    def hide(self):
        self.tray_icon.hide()

    def show_message(self, title: str, message: str):
        """Show a notification message."""
        self.tray_icon.showMessage(
            title,
            message,
            QSystemTrayIcon.MessageIcon.Information,
            2000
        )
