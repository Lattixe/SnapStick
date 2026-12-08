from PyQt6.QtWidgets import (
    QWidget, QVBoxLayout, QHBoxLayout, QScrollArea, QLabel,
    QPushButton, QFrame, QGraphicsDropShadowEffect, QApplication, QMenu
)
from PyQt6.QtCore import Qt, QPoint, QPropertyAnimation, QEasingCurve, pyqtSignal, QMimeData, QUrl, QSize, QByteArray, QBuffer, QIODevice, QTimer
from PyQt6.QtGui import QPixmap, QColor, QDrag, QImage, QPainter, QPainterPath

from src.utils.image_export import save_capture_as
from src.utils.screen_utils import get_primary_available_geometry


class HistoryCard(QWidget):
    """Minimal screenshot card - just the image with subtle hover state."""
    clicked = pyqtSignal(object)
    drag_started = pyqtSignal(object)
    menu_requested = pyqtSignal(object, QPoint)

    def __init__(self, pixmap: QPixmap, temp_path: str, timestamp: str):
        super().__init__()
        self.pixmap = pixmap
        self.temp_path = temp_path
        self.timestamp = timestamp
        self.selected = False
        self.drag_start_pos = None
        self._drag_occurred = False
        self._hovered = False

        self._setup_ui()

    def _setup_ui(self):
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setAttribute(Qt.WidgetAttribute.WA_Hover)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(6)

        # Thumbnail with rounded corners
        self.thumb_label = QLabel()
        thumb = self.pixmap.scaled(
            176, 100,
            Qt.AspectRatioMode.KeepAspectRatio,
            Qt.TransformationMode.SmoothTransformation
        )
        # Apply rounded corners to thumbnail
        rounded_thumb = self._round_pixmap(thumb, 8)
        self.thumb_label.setPixmap(rounded_thumb)
        self.setToolTip(f"{self.pixmap.width()} × {self.pixmap.height()} pixels • Right-click to save")
        self.thumb_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.thumb_label.setStyleSheet("background: transparent;")
        layout.addWidget(self.thumb_label)

        # Timestamp - subtle, small
        self.time_label = QLabel(self.timestamp)
        self.time_label.setStyleSheet("""
            color: rgba(0, 0, 0, 0.4);
            font-size: 11px;
            font-weight: 400;
            background: transparent;
        """)
        self.time_label.setAlignment(Qt.AlignmentFlag.AlignLeft)
        layout.addWidget(self.time_label)

        self.setFixedWidth(176)

    def contextMenuEvent(self, event):
        self.menu_requested.emit(self, event.globalPos())

    def _round_pixmap(self, pixmap: QPixmap, radius: int) -> QPixmap:
        """Create a pixmap with rounded corners."""
        rounded = QPixmap(pixmap.size())
        rounded.fill(Qt.GlobalColor.transparent)

        painter = QPainter(rounded)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)

        path = QPainterPath()
        path.addRoundedRect(0, 0, pixmap.width(), pixmap.height(), radius, radius)
        painter.setClipPath(path)
        painter.drawPixmap(0, 0, pixmap)
        painter.end()

        return rounded

    def _update_style(self):
        if self.selected:
            self.thumb_label.setStyleSheet("""
                background: transparent;
                border: 2px solid rgba(0, 0, 0, 0.8);
                border-radius: 10px;
            """)
            self.time_label.setStyleSheet("""
                color: rgba(0, 0, 0, 0.7);
                font-size: 11px;
                font-weight: 500;
                background: transparent;
            """)
        elif self._hovered:
            self.thumb_label.setStyleSheet("""
                background: transparent;
                border: 1px solid rgba(0, 0, 0, 0.1);
                border-radius: 10px;
            """)
            self.time_label.setStyleSheet("""
                color: rgba(0, 0, 0, 0.5);
                font-size: 11px;
                font-weight: 400;
                background: transparent;
            """)
        else:
            self.thumb_label.setStyleSheet("background: transparent;")
            self.time_label.setStyleSheet("""
                color: rgba(0, 0, 0, 0.4);
                font-size: 11px;
                font-weight: 400;
                background: transparent;
            """)

    def set_selected(self, selected: bool):
        self.selected = selected
        self._update_style()

    def enterEvent(self, event):
        self._hovered = True
        self._update_style()
        super().enterEvent(event)

    def leaveEvent(self, event):
        self._hovered = False
        self._update_style()
        super().leaveEvent(event)

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self.drag_start_pos = event.pos()
            self._drag_occurred = False

    def mouseMoveEvent(self, event):
        if self.drag_start_pos is None:
            return

        if (event.pos() - self.drag_start_pos).manhattanLength() < 10:
            return

        self._drag_occurred = True
        self.drag_started.emit(self)
        self.drag_start_pos = None

    def mouseReleaseEvent(self, event):
        # Only emit click if no drag occurred
        if event.button() == Qt.MouseButton.LeftButton and not self._drag_occurred:
            self.clicked.emit(self)
        self.drag_start_pos = None
        self._drag_occurred = False


class HistoryPanel(QWidget):
    """Minimal floating history panel - Linear/OpenAI inspired."""
    closed = pyqtSignal()

    PANEL_WIDTH = 208
    CARD_SPACING = 16
    AUTO_HIDE_DELAY = 8000  # 8 seconds

    def __init__(self):
        super().__init__()
        self.cards: list[HistoryCard] = []
        self.history_items: list[dict] = []
        self.is_visible = False
        self._is_animating = False  # Track animation state
        self._last_clicked_card = None  # Track for shift-click range selection
        self.anim = None
        self._modal_active = False

        # Auto-hide timer
        self._auto_hide_timer = QTimer(self)
        self._auto_hide_timer.setSingleShot(True)
        self._auto_hide_timer.timeout.connect(self.hide_panel)

        self._setup_window()
        self._setup_ui()

    def _setup_window(self):
        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint |
            Qt.WindowType.WindowStaysOnTopHint |
            Qt.WindowType.Tool
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)

        screen = get_primary_available_geometry()
        self.panel_height = screen.height() - 40
        self.setFixedSize(self.PANEL_WIDTH + 24, self.panel_height)

        self.hidden_x = screen.right() + 10
        self.visible_x = screen.right() - self.PANEL_WIDTH - 16
        self.panel_y = screen.top() + 20

        self.move(self.hidden_x, self.panel_y)

    def _setup_ui(self):
        main_layout = QHBoxLayout(self)
        main_layout.setContentsMargins(12, 0, 12, 0)

        # Main container - clean white with subtle shadow
        self.container = QFrame()
        self.container.setStyleSheet("""
            QFrame {
                background: rgba(255, 255, 255, 0.98);
                border-radius: 12px;
                border: none;
            }
        """)

        # Subtle shadow
        shadow = QGraphicsDropShadowEffect()
        shadow.setBlurRadius(40)
        shadow.setColor(QColor(0, 0, 0, 25))
        shadow.setOffset(0, 4)
        self.container.setGraphicsEffect(shadow)

        container_layout = QVBoxLayout(self.container)
        container_layout.setContentsMargins(16, 20, 16, 16)
        container_layout.setSpacing(0)

        # Header - minimal
        header = QHBoxLayout()
        header.setContentsMargins(0, 0, 0, 16)

        title = QLabel("History")
        title.setStyleSheet("""
            font-size: 13px;
            font-weight: 600;
            color: rgba(0, 0, 0, 0.85);
            letter-spacing: -0.2px;
        """)
        header.addWidget(title)

        header.addStretch()

        # Copy button - minimal pill style
        self.copy_btn = QPushButton("Copy")
        self.copy_btn.setStyleSheet("""
            QPushButton {
                background: rgba(0, 0, 0, 0.06);
                color: rgba(0, 0, 0, 0.7);
                border: none;
                border-radius: 4px;
                padding: 5px 10px;
                font-size: 11px;
                font-weight: 500;
            }
            QPushButton:hover {
                background: rgba(0, 0, 0, 0.1);
                color: rgba(0, 0, 0, 0.85);
            }
            QPushButton:disabled {
                background: transparent;
                color: rgba(0, 0, 0, 0.25);
            }
        """)
        self.copy_btn.clicked.connect(self._copy_selected)
        self.copy_btn.setEnabled(False)
        self.copy_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        header.addWidget(self.copy_btn)

        # Close button - just an X, very minimal
        close_btn = QPushButton()
        close_btn.setText("\u2715")
        close_btn.setFixedSize(24, 24)
        close_btn.setStyleSheet("""
            QPushButton {
                background: transparent;
                color: rgba(0, 0, 0, 0.35);
                border: none;
                font-size: 12px;
                font-weight: 400;
            }
            QPushButton:hover {
                color: rgba(0, 0, 0, 0.7);
            }
        """)
        close_btn.clicked.connect(self.hide_panel)
        close_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        header.addWidget(close_btn)

        container_layout.addLayout(header)

        # Thin separator line
        separator = QFrame()
        separator.setFixedHeight(1)
        separator.setStyleSheet("background: rgba(0, 0, 0, 0.06);")
        container_layout.addWidget(separator)

        # Scroll area - clean
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        scroll.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        scroll.setStyleSheet("""
            QScrollArea {
                border: none;
                background: transparent;
            }
            QScrollArea > QWidget > QWidget {
                background: transparent;
            }
            QScrollBar:vertical {
                width: 4px;
                background: transparent;
                margin: 4px 0;
            }
            QScrollBar::handle:vertical {
                background: rgba(0, 0, 0, 0.15);
                border-radius: 2px;
                min-height: 40px;
            }
            QScrollBar::handle:vertical:hover {
                background: rgba(0, 0, 0, 0.25);
            }
            QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
                height: 0px;
            }
            QScrollBar::add-page:vertical, QScrollBar::sub-page:vertical {
                background: transparent;
            }
        """)

        self.cards_widget = QWidget()
        self.cards_widget.setStyleSheet("background: transparent;")
        self.cards_layout = QVBoxLayout(self.cards_widget)
        self.cards_layout.setContentsMargins(0, 16, 0, 8)
        self.cards_layout.setSpacing(self.CARD_SPACING)
        self.cards_layout.setAlignment(Qt.AlignmentFlag.AlignTop)

        # Empty state - minimal
        self.empty_label = QLabel("No screenshots yet")
        self.empty_label.setStyleSheet("""
            color: rgba(0, 0, 0, 0.3);
            font-size: 12px;
            padding: 40px 0;
        """)
        self.empty_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.cards_layout.addWidget(self.empty_label)

        scroll.setWidget(self.cards_widget)
        container_layout.addWidget(scroll)

        # Hint - very subtle at bottom
        hint = QLabel("Right-click to save • Ctrl+S selected")
        hint.setStyleSheet("""
            color: rgba(0, 0, 0, 0.25);
            font-size: 10px;
            padding-top: 8px;
        """)
        hint.setAlignment(Qt.AlignmentFlag.AlignCenter)
        container_layout.addWidget(hint)

        main_layout.addWidget(self.container)

    def add_screenshot(self, pixmap: QPixmap, temp_path: str, timestamp: str):
        """Add a new screenshot to history."""
        self.history_items.insert(0, {
            'pixmap': pixmap,
            'temp_path': temp_path,
            'timestamp': timestamp
        })

        self.empty_label.hide()

        card = HistoryCard(pixmap, temp_path, timestamp)
        card.clicked.connect(self._on_card_clicked)
        card.drag_started.connect(self._on_drag_started)
        card.menu_requested.connect(self._show_card_menu)

        self.cards.insert(0, card)
        self.cards_layout.insertWidget(0, card)

    def _show_card_menu(self, card: HistoryCard, position: QPoint):
        self._modal_active = True
        self._auto_hide_timer.stop()
        try:
            menu = QMenu(self)
            action = menu.addAction("Save As…")
            if menu.exec(position) == action:
                save_capture_as(self, card.pixmap, card.temp_path)
        finally:
            self._modal_active = False
            self._reset_auto_hide_timer()

    def _save_selected(self):
        selected = [card for card in self.cards if card.selected]
        if len(selected) != 1:
            return
        self._modal_active = True
        self._auto_hide_timer.stop()
        try:
            save_capture_as(self, selected[0].pixmap, selected[0].temp_path)
        finally:
            self._modal_active = False
            self._reset_auto_hide_timer()

    def _on_card_clicked(self, card: HistoryCard):
        """Handle card click for selection with Windows-style behavior."""
        self._reset_auto_hide_timer()
        modifiers = QApplication.keyboardModifiers()

        if modifiers & Qt.KeyboardModifier.ShiftModifier and self._last_clicked_card is not None:
            # Shift+Click: Select range from last clicked to current
            if self._last_clicked_card in self.cards and card in self.cards:
                start_idx = self.cards.index(self._last_clicked_card)
                end_idx = self.cards.index(card)

                # Ensure start <= end
                if start_idx > end_idx:
                    start_idx, end_idx = end_idx, start_idx

                # Select all cards in range
                for i, c in enumerate(self.cards):
                    if start_idx <= i <= end_idx:
                        c.set_selected(True)
            # Don't update _last_clicked_card on shift-click (Windows behavior)

        elif modifiers & Qt.KeyboardModifier.ControlModifier:
            # Ctrl+Click: Toggle individual selection without affecting others
            card.set_selected(not card.selected)
            self._last_clicked_card = card

        else:
            # Regular click: Single select (deselect others)
            was_selected = card.selected
            for c in self.cards:
                c.set_selected(c == card and not was_selected)
            self._last_clicked_card = card if not was_selected else None

        self._update_copy_button()

    def _on_drag_started(self, card: HistoryCard):
        """Start drag operation."""
        selected_cards = [c for c in self.cards if c.selected]
        if not selected_cards:
            selected_cards = [card]

        drag = QDrag(self)
        mime_data = QMimeData()

        if len(selected_cards) == 1:
            pixmap = selected_cards[0].pixmap

            byte_array = QByteArray()
            buffer = QBuffer(byte_array)
            buffer.open(QIODevice.OpenModeFlag.WriteOnly)
            pixmap.save(buffer, "PNG")
            buffer.close()

            mime_data.setData("image/png", byte_array)
            mime_data.setImageData(pixmap.toImage())
            mime_data.setData("application/octet-stream", byte_array)

        urls = [QUrl.fromLocalFile(c.temp_path) for c in selected_cards]
        mime_data.setUrls(urls)

        drag.setMimeData(mime_data)

        if len(selected_cards) == 1:
            preview = selected_cards[0].pixmap.scaled(
                80, 80,
                Qt.AspectRatioMode.KeepAspectRatio,
                Qt.TransformationMode.FastTransformation
            )
        else:
            preview = QPixmap(90, 90)
            preview.fill(Qt.GlobalColor.transparent)
            painter = QPainter(preview)
            for i, c in enumerate(selected_cards[:3]):
                offset = i * 5
                thumb = c.pixmap.scaled(70, 70, Qt.AspectRatioMode.KeepAspectRatio)
                painter.drawPixmap(offset, offset, thumb)
            painter.end()

        drag.setPixmap(preview)
        drag.setHotSpot(QPoint(preview.width() // 2, preview.height() // 2))
        drag.exec(Qt.DropAction.CopyAction)

    def _update_copy_button(self):
        """Update copy button state."""
        selected = sum(1 for c in self.cards if c.selected)
        self.copy_btn.setEnabled(selected > 0)
        if selected > 1:
            self.copy_btn.setText(f"Copy ({selected})")
        else:
            self.copy_btn.setText("Copy")

    def _copy_selected(self):
        """Copy selected screenshots to clipboard."""
        self._reset_auto_hide_timer()
        selected_cards = [c for c in self.cards if c.selected]
        if not selected_cards:
            return

        clipboard = QApplication.clipboard()

        if len(selected_cards) == 1:
            clipboard.setImage(selected_cards[0].pixmap.toImage())
        else:
            mime_data = QMimeData()
            urls = [QUrl.fromLocalFile(c.temp_path) for c in selected_cards]
            mime_data.setUrls(urls)
            clipboard.setMimeData(mime_data)

        self._flash_copy_feedback()

    def _flash_copy_feedback(self):
        """Visual feedback for copy - subtle color change."""
        self.copy_btn.setStyleSheet("""
            QPushButton {
                background: rgba(34, 197, 94, 0.15);
                color: rgba(22, 163, 74, 1);
                border: none;
                border-radius: 4px;
                padding: 5px 10px;
                font-size: 11px;
                font-weight: 500;
            }
        """)
        QTimer.singleShot(300, self._reset_copy_button_style)

    def _reset_copy_button_style(self):
        """Reset copy button to default style."""
        self.copy_btn.setStyleSheet("""
            QPushButton {
                background: rgba(0, 0, 0, 0.06);
                color: rgba(0, 0, 0, 0.7);
                border: none;
                border-radius: 4px;
                padding: 5px 10px;
                font-size: 11px;
                font-weight: 500;
            }
            QPushButton:hover {
                background: rgba(0, 0, 0, 0.1);
                color: rgba(0, 0, 0, 0.85);
            }
            QPushButton:disabled {
                background: transparent;
                color: rgba(0, 0, 0, 0.25);
            }
        """)

    def _reset_auto_hide_timer(self):
        """Reset the auto-hide timer on user interaction."""
        if self.is_visible and not self._modal_active:
            self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)

    def show_panel(self):
        """Animate panel sliding in from right."""
        if self.is_visible or self._is_animating:
            return

        # Stop any existing animation
        if self.anim is not None:
            self.anim.stop()

        self._is_animating = True
        self.is_visible = True

        self.show()
        self.activateWindow()
        self.setFocus()

        # Start auto-hide timer
        self._auto_hide_timer.start(self.AUTO_HIDE_DELAY)

        self.anim = QPropertyAnimation(self, b"pos")
        self.anim.setDuration(200)
        self.anim.setStartValue(QPoint(self.hidden_x, self.panel_y))
        self.anim.setEndValue(QPoint(self.visible_x, self.panel_y))
        self.anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self.anim.finished.connect(self._on_show_finished)
        self.anim.start()

    def _on_show_finished(self):
        """Called when show animation completes."""
        self._is_animating = False

    def hide_panel(self):
        """Animate panel sliding out to right."""
        if not self.is_visible or self._is_animating or self._modal_active:
            return

        # Stop auto-hide timer
        self._auto_hide_timer.stop()

        # Stop any existing animation
        if self.anim is not None:
            self.anim.stop()

        self._is_animating = True
        self.is_visible = False

        self.anim = QPropertyAnimation(self, b"pos")
        self.anim.setDuration(150)
        self.anim.setStartValue(QPoint(self.visible_x, self.panel_y))
        self.anim.setEndValue(QPoint(self.hidden_x, self.panel_y))
        self.anim.setEasingCurve(QEasingCurve.Type.InCubic)
        self.anim.finished.connect(self._on_hide_finished)
        self.anim.start()

        self.closed.emit()

    def _on_hide_finished(self):
        """Called when hide animation completes."""
        self._is_animating = False
        self.hide()

    def toggle_panel(self):
        """Toggle panel visibility."""
        if self._is_animating:
            return  # Ignore toggle during animation
        if self.is_visible:
            self.hide_panel()
        else:
            self.show_panel()

    def keyPressEvent(self, event):
        self._reset_auto_hide_timer()
        if event.key() == Qt.Key.Key_Escape:
            self.hide_panel()
        elif event.key() == Qt.Key.Key_A and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            # Ctrl+A: Select all
            for card in self.cards:
                card.set_selected(True)
            self._update_copy_button()
        elif event.key() == Qt.Key.Key_C and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            # Ctrl+C: Copy selected
            self._copy_selected()
        elif event.key() == Qt.Key.Key_S and event.modifiers() & Qt.KeyboardModifier.ControlModifier:
            self._save_selected()
        super().keyPressEvent(event)

    def focusOutEvent(self, event):
        super().focusOutEvent(event)

    def enterEvent(self, event):
        """Reset auto-hide timer when mouse enters panel."""
        self._reset_auto_hide_timer()
        super().enterEvent(event)

    def mousePressEvent(self, event):
        """Reset auto-hide timer on any mouse click."""
        self._reset_auto_hide_timer()
        super().mousePressEvent(event)

    def wheelEvent(self, event):
        """Reset auto-hide timer on scroll."""
        self._reset_auto_hide_timer()
        super().wheelEvent(event)
