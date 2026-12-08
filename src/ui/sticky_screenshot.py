from PyQt6.QtWidgets import QWidget, QLabel, QPushButton, QVBoxLayout, QFrame, QGraphicsDropShadowEffect, QApplication, QMenu
from PyQt6.QtCore import Qt, QMimeData, QUrl, QPoint, pyqtSignal, QByteArray, QBuffer, QIODevice, QTimer, QPropertyAnimation, QEasingCurve
from PyQt6.QtGui import QDrag, QPixmap, QColor, QImage, QAction

from src.utils.image_export import save_capture_as
from src.utils.styles import Styles
from src.utils.screen_utils import get_primary_available_geometry


class StickyScreenshot(QWidget):
    closed = pyqtSignal(object)
    copied = pyqtSignal()  # Signal when image is copied
    auto_hidden = pyqtSignal(object)  # Signal when auto-hidden after timeout

    MAX_THUMBNAIL_WIDTH = 280
    MAX_THUMBNAIL_HEIGHT = 200  # Constrain tall screenshots
    SHADOW_RADIUS = 15
    AUTO_HIDE_DELAY = 8000  # 8 seconds

    def __init__(self, pixmap: QPixmap, temp_file_path: str):
        super().__init__()
        self.temp_file_path = temp_file_path
        self.full_pixmap = pixmap  # Store full resolution for drag
        self.drag_start_pos = None
        self._drag_pixmap = None
        self._is_hovered = False
        self._modal_active = False
        self._hide_animation = None

        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint |
            Qt.WindowType.WindowStaysOnTopHint |
            Qt.WindowType.Tool
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setFocusPolicy(Qt.FocusPolicy.ClickFocus)  # Allow keyboard focus

        # Auto-hide timer
        self._auto_hide_timer = QTimer(self)
        self._auto_hide_timer.setSingleShot(True)
        self._auto_hide_timer.timeout.connect(self._on_auto_hide_timeout)

        self._setup_ui(pixmap)

    def _setup_ui(self, pixmap: QPixmap):
        # Calculate scale factor based on both width AND height constraints
        width_scale = min(1.0, self.MAX_THUMBNAIL_WIDTH / pixmap.width())
        height_scale = min(1.0, self.MAX_THUMBNAIL_HEIGHT / pixmap.height())
        scale_factor = min(width_scale, height_scale)

        new_width = int(pixmap.width() * scale_factor)
        new_height = int(pixmap.height() * scale_factor)

        self.display_pixmap = pixmap.scaled(
            new_width,
            new_height,
            Qt.AspectRatioMode.KeepAspectRatio,
            Qt.TransformationMode.SmoothTransformation
        )

        main_layout = QVBoxLayout(self)
        main_layout.setContentsMargins(self.SHADOW_RADIUS, self.SHADOW_RADIUS,
                                       self.SHADOW_RADIUS, self.SHADOW_RADIUS)

        self.container = QFrame()
        self.container.setStyleSheet(Styles.SCREENSHOT_CONTAINER)

        shadow = QGraphicsDropShadowEffect()
        shadow.setBlurRadius(self.SHADOW_RADIUS)
        shadow.setColor(QColor(0, 0, 0, 80))
        shadow.setOffset(0, 2)
        self.container.setGraphicsEffect(shadow)

        container_layout = QVBoxLayout(self.container)
        container_layout.setContentsMargins(4, 4, 4, 4)
        container_layout.setSpacing(0)

        self.image_label = QLabel()
        self.image_label.setPixmap(self.display_pixmap)
        self.image_label.setToolTip(f"{pixmap.width()} × {pixmap.height()} pixels • Right-click to save")
        self.image_label.setAlignment(Qt.AlignmentFlag.AlignCenter)

        container_layout.addWidget(self.image_label)
        main_layout.addWidget(self.container)

        self.close_btn = QPushButton("×")
        self.close_btn.setStyleSheet(Styles.CLOSE_BUTTON)
        self.close_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.close_btn.clicked.connect(self._on_close)
        self.close_btn.setParent(self)
        self.close_btn.hide()

        total_width = self.display_pixmap.width() + 8 + (self.SHADOW_RADIUS * 2)
        total_height = self.display_pixmap.height() + 8 + (self.SHADOW_RADIUS * 2)
        self.setFixedSize(total_width, total_height)

    def _position_close_button(self):
        btn_x = self.width() - self.close_btn.width() - self.SHADOW_RADIUS - 2
        btn_y = self.SHADOW_RADIUS + 2
        self.close_btn.move(btn_x, btn_y)

    def showEvent(self, event):
        super().showEvent(event)
        self._position_close_button()
        # Start auto-hide timer when shown
        self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)

    def enterEvent(self, event):
        self._is_hovered = True
        self.close_btn.show()
        # Stop auto-hide timer while hovering
        self._auto_hide_timer.stop()
        super().enterEvent(event)

    def leaveEvent(self, event):
        self._is_hovered = False
        self.close_btn.hide()
        # Restart auto-hide timer when mouse leaves
        if not self._modal_active:
            self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)
        super().leaveEvent(event)

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self.drag_start_pos = event.pos()
            self.setFocus()  # Take keyboard focus on click

    def mouseDoubleClickEvent(self, event):
        """Double-click to copy image to clipboard."""
        if event.button() == Qt.MouseButton.LeftButton:
            self._copy_to_clipboard()

    def contextMenuEvent(self, event):
        """Show right-click context menu with Copy option."""
        menu = QMenu(self)
        menu.setStyleSheet("""
            QMenu {
                background: rgba(255, 255, 255, 0.98);
                border: 1px solid rgba(0, 0, 0, 0.1);
                border-radius: 8px;
                padding: 4px;
            }
            QMenu::item {
                padding: 8px 24px;
                border-radius: 4px;
                font-size: 13px;
                color: rgba(0, 0, 0, 0.85);
            }
            QMenu::item:selected {
                background: rgba(0, 0, 0, 0.06);
            }
        """)

        copy_action = menu.addAction("Copy")
        copy_action.triggered.connect(self._copy_to_clipboard)

        save_action = menu.addAction("Save As…")
        save_action.triggered.connect(self._save_as)

        close_action = menu.addAction("Close")
        close_action.triggered.connect(self._on_close)

        self._modal_active = True
        self._auto_hide_timer.stop()
        try:
            menu.exec(event.globalPos())
        finally:
            self._modal_active = False
            if self.isVisible() and not self._is_hovered:
                self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)

    def mouseMoveEvent(self, event):
        if self.drag_start_pos is None:
            return

        if (event.pos() - self.drag_start_pos).manhattanLength() < 10:
            return

        drag = QDrag(self)
        mime_data = QMimeData()

        # Convert pixmap to PNG bytes
        byte_array = QByteArray()
        buffer = QBuffer(byte_array)
        buffer.open(QIODevice.OpenModeFlag.WriteOnly)
        self.full_pixmap.save(buffer, "PNG")
        buffer.close()

        # Set image data formats (works with most apps)
        mime_data.setImageData(self.full_pixmap.toImage())
        mime_data.setData("image/png", byte_array)

        # Set file URL for file managers and apps that need file paths
        # Note: Some Electron apps (like Claude desktop) may read URL as text
        # For those apps, use Ctrl+V after copying instead of drag
        mime_data.setUrls([QUrl.fromLocalFile(self.temp_file_path)])

        drag.setMimeData(mime_data)

        # Cache drag pixmap to avoid repeated scaling
        if self._drag_pixmap is None:
            self._drag_pixmap = self.display_pixmap.scaled(
                80, 80,
                Qt.AspectRatioMode.KeepAspectRatio,
                Qt.TransformationMode.FastTransformation
            )
        drag.setPixmap(self._drag_pixmap)
        drag.setHotSpot(QPoint(self._drag_pixmap.width() // 2, self._drag_pixmap.height() // 2))

        drag.exec(Qt.DropAction.CopyAction)
        self.drag_start_pos = None

    def mouseReleaseEvent(self, event):
        self.drag_start_pos = None

    def keyPressEvent(self, event):
        """Handle Ctrl+C to copy image to clipboard."""
        if event.key() == Qt.Key.Key_C and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            self._copy_to_clipboard()
        elif event.key() == Qt.Key.Key_S and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            self._save_as()
        super().keyPressEvent(event)

    def _save_as(self):
        was_modal = self._modal_active
        self._modal_active = True
        self._auto_hide_timer.stop()
        try:
            save_capture_as(self, self.full_pixmap, self.temp_file_path)
        finally:
            self._modal_active = was_modal
            if not was_modal and self.isVisible() and not self._is_hovered:
                self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)

    def _copy_to_clipboard(self):
        """Copy the full resolution image to clipboard."""
        clipboard = QApplication.clipboard()
        clipboard.setImage(self.full_pixmap.toImage())
        self.copied.emit()

    def _on_auto_hide_timeout(self):
        """Animate sliding off to the right when auto-hide timer expires."""
        if self._is_hovered or self._modal_active:
            # Don't auto-hide if user is hovering
            return

        # Get screen geometry to calculate off-screen position
        screen = get_primary_available_geometry()

        # Animate sliding to the right (off-screen)
        self._hide_animation = QPropertyAnimation(self, b"pos")
        self._hide_animation.setDuration(400)
        self._hide_animation.setStartValue(self.pos())
        self._hide_animation.setEndValue(QPoint(screen.right() + 50, self.pos().y()))
        self._hide_animation.setEasingCurve(QEasingCurve.Type.InCubic)
        self._hide_animation.finished.connect(self._on_auto_hide_finished)
        self._hide_animation.start()

    def _on_auto_hide_finished(self):
        """Called when auto-hide animation completes."""
        self.auto_hidden.emit(self)
        self.hide()
        self.deleteLater()

    def stop_auto_hide(self):
        """Stop the auto-hide timer (called externally if needed)."""
        self._auto_hide_timer.stop()

    def _on_close(self):
        self._auto_hide_timer.stop()
        self.closed.emit(self)
        self.close()
        self.deleteLater()
