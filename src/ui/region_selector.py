from PyQt6.QtWidgets import QWidget, QRubberBand, QLabel, QApplication
from PyQt6.QtCore import Qt, QRect, QPoint, QSize, pyqtSignal, QTimer
from PyQt6.QtGui import QPainter, QColor, QCursor, QPen, QPixmap


class RegionSelector(QWidget):
    region_selected = pyqtSignal(QRect)
    selection_cancelled = pyqtSignal()

    def __init__(self, virtual_geometry: QRect):
        super().__init__()
        self.virtual_geometry = virtual_geometry
        self.setGeometry(virtual_geometry)

        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint |
            Qt.WindowType.WindowStaysOnTopHint
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setAttribute(Qt.WidgetAttribute.WA_OpaquePaintEvent, False)
        self.setCursor(QCursor(Qt.CursorShape.CrossCursor))
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)

        self._overlay_pixmap = None

        self.rubber_band = QRubberBand(QRubberBand.Shape.Rectangle, self)
        self.rubber_band.setStyleSheet("""
            QRubberBand {
                border: 2px dashed white;
                background: rgba(255, 255, 255, 30);
            }
        """)

        self.origin = QPoint()
        self.is_selecting = False

        self.size_label = QLabel(self)
        self.size_label.setStyleSheet("""
            QLabel {
                background: rgba(0, 0, 0, 0.7);
                color: white;
                padding: 4px 8px;
                border-radius: 4px;
                font-size: 12px;
            }
        """)
        self.size_label.hide()

    def showEvent(self, event):
        super().showEvent(event)
        self.activateWindow()
        self.setFocus()

    def paintEvent(self, event):
        painter = QPainter(self)

        # Cache the overlay for better performance
        if self._overlay_pixmap is None:
            self._overlay_pixmap = QPixmap(self.size())
            self._overlay_pixmap.fill(QColor(0, 0, 0, 100))

        painter.drawPixmap(0, 0, self._overlay_pixmap)

        if self.is_selecting and self.rubber_band.isVisible():
            rb_rect = self.rubber_band.geometry()
            painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_Clear)
            painter.fillRect(rb_rect, Qt.GlobalColor.transparent)
            painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceOver)

            pen = QPen(QColor(255, 255, 255), 2, Qt.PenStyle.DashLine)
            painter.setPen(pen)
            painter.drawRect(rb_rect.adjusted(0, 0, -1, -1))

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self.origin = event.pos()
            self.rubber_band.setGeometry(QRect(self.origin, QSize()))
            self.rubber_band.show()
            self.is_selecting = True

    def mouseMoveEvent(self, event):
        if self.is_selecting:
            rect = QRect(self.origin, event.pos()).normalized()
            self.rubber_band.setGeometry(rect)

            self.size_label.setText(f"{rect.width()} x {rect.height()}")
            self.size_label.adjustSize()

            label_x = rect.right() + 10
            label_y = rect.bottom() + 10

            if label_x + self.size_label.width() > self.width():
                label_x = rect.left() - self.size_label.width() - 10
            if label_y + self.size_label.height() > self.height():
                label_y = rect.top() - self.size_label.height() - 10

            self.size_label.move(label_x, label_y)
            self.size_label.show()

            self.update()

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton and self.is_selecting:
            self.rubber_band.hide()
            self.size_label.hide()
            self.is_selecting = False

            selected_rect = QRect(self.origin, event.pos()).normalized()

            if selected_rect.width() > 5 and selected_rect.height() > 5:
                screen_rect = selected_rect.translated(self.virtual_geometry.topLeft())
                # Hide overlay first, then capture after a short delay
                self.hide()
                QApplication.processEvents()  # Ensure the window is hidden
                # Small delay to ensure screen is updated
                QTimer.singleShot(50, lambda: self._emit_and_close(screen_rect))
            else:
                self.selection_cancelled.emit()
                self.close()

    def _emit_and_close(self, screen_rect):
        self.region_selected.emit(screen_rect)
        self.close()

    def keyPressEvent(self, event):
        if event.key() == Qt.Key.Key_Escape:
            self.selection_cancelled.emit()
            self.close()
