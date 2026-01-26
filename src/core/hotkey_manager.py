from PyQt6.QtCore import QObject, pyqtSignal
from pynput import keyboard


class HotkeyManager(QObject):
    screenshot_triggered = pyqtSignal()
    history_triggered = pyqtSignal()

    def __init__(self):
        super().__init__()
        self._hotkey_listener = None
        self._keyboard_listener = None
        self._pressed_keys = set()

    def start(self):
        # Use GlobalHotKeys for screenshot
        self._hotkey_listener = keyboard.GlobalHotKeys({
            '<shift>+<alt>+<backspace>': self._on_screenshot_hotkey,
        })
        self._hotkey_listener.start()

        # Use regular listener for history (Shift+Alt+=)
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
        # Check if this is the = key being pressed
        is_equals_key = hasattr(key, 'char') and key.char in ('=', '+')

        # Only trigger on fresh = press, not when already held
        if is_equals_key and key in self._pressed_keys:
            return  # Already pressed, ignore repeat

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

        # Trigger only on = key press (not hold), when shift+alt are held
        if shift_pressed and alt_pressed and is_equals_key:
            self.history_triggered.emit()

    def _on_key_release(self, key):
        self._pressed_keys.discard(key)

    def _on_screenshot_hotkey(self):
        self.screenshot_triggered.emit()
