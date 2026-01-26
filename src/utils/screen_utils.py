from PyQt6.QtWidgets import QApplication
from PyQt6.QtCore import QRect


def get_virtual_desktop_geometry() -> QRect:
    """Get the bounding rectangle spanning all monitors."""
    screens = QApplication.screens()
    if not screens:
        return QRect(0, 0, 1920, 1080)

    combined = screens[0].geometry()
    for screen in screens[1:]:
        combined = combined.united(screen.geometry())

    return combined


def get_primary_available_geometry() -> QRect:
    """Get primary screen geometry minus taskbar."""
    primary = QApplication.primaryScreen()
    if primary is None:
        return QRect(0, 0, 1920, 1080)
    return primary.availableGeometry()
