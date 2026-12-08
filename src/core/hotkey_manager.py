from PyQt6.QtCore import QObject, pyqtSignal
from pynput import keyboard

from .media_hotkey import is_media_hotkey, resolve_media_hotkey


class HotkeyManager(QObject):
    screenshot_triggered = pyqtSignal()
    history_triggered = pyqtSignal()
    media_grab_triggered = pyqtSignal()

    def __init__(self, media_hotkey=None):
        super().__init__()
        self._hotkey_listener = None
        self._keyboard_listener = None
        self._pressed_keys = set()
        if media_hotkey is None:
            try:
                from .config import Config
                media_hotkey = Config().get("media_grab_hotkey")
            except Exception:
                media_hotkey = None
        self._media_chars = resolve_media_hotkey(media_hotkey)

    def start(self):
        # Use GlobalHotKeys for screenshot
        self._hotkey_listener = keyboard.GlobalHotKeys({
            '<shift>+<alt>+<backspace>': self._on_screenshot_hotkey,
        })
        self._hotkey_listener.start()

        # Low-level hook, not GlobalHotKeys. Shift makes `=` arrive as `+`
        # and main-row `-` arrive as `_`, so the history chord and the
        # Shift+Alt+- media chord are both matched here. Numpad `-` is
        # included by virtual key when the media chord is minus.
        self._keyboard_listener = keyboard.Listener(
            on_press=self._on_key_press,
            on_release=self._on_key_release
        )
        self._keyboard_listener.start()

    def stop(self):
        if self._hotkey_listener is not None:
            self._hotkey_listener.stop()
            self._hotkey_listener = None
        if self._keyboard_listener is not None:
            self._keyboard_listener.stop()
            self._keyboard_listener = None

    def _on_key_press(self, key):
        # Check if this is the = key being pressed. Shift+Alt+= stays history.
        is_equals_key = hasattr(key, 'char') and key.char in ('=', '+')
        is_media = is_media_hotkey(key, self._media_chars)

        # Only trigger on a fresh press, not when the key is already held.
        if (is_equals_key or is_media) and key in self._pressed_keys:
            return

        self._pressed_keys.add(key)

        # Check for Shift+Alt+=
        shift_pressed = (
            keyboard.Key.shift in self._pressed_keys or
            keyboard.Key.shift_l in self._pressed_keys or
            keyboard.Key.shift_r in self._pressed_keys
        )
        alt_pressed = (
            keyboard.Key.alt in self._pressed_keys or
            keyboard.Key.alt_l in self._pressed_keys or
            keyboard.Key.alt_r in self._pressed_keys or
            keyboard.Key.alt_gr in self._pressed_keys
        )

        # Trigger only on the key press (not hold), when shift+alt are held.
        # History wins if a config ever names the equals key.
        if shift_pressed and alt_pressed and is_equals_key:
            self.history_triggered.emit()
            return
        if shift_pressed and alt_pressed and is_media:
            self.media_grab_triggered.emit()

    def _on_key_release(self, key):
        self._pressed_keys.discard(key)

    def _on_screenshot_hotkey(self):
        self.screenshot_triggered.emit()
