import unittest

from pynput import keyboard
from PyQt6.QtCore import QCoreApplication

from src.core.hotkey_manager import HotkeyManager
from src.core.media_hotkey import (
    CHROME_COMMAND,
    DEFAULT_SPEC,
    MAIN_ROW_MINUS_VK,
    NUMPAD_MINUS_VK,
    is_media_hotkey,
    resolve_media_hotkey,
)


class Key:
    def __init__(self, char=None, vk=None):
        self.char = char
        self.vk = vk


class MediaHotkeyTests(unittest.TestCase):
    def test_default_is_minus_and_history_equals_stays_put(self):
        self.assertEqual(DEFAULT_SPEC, "<shift>+<alt>+-")
        self.assertEqual(CHROME_COMMAND, "Alt+Shift+0")
        self.assertEqual(resolve_media_hotkey(None), frozenset({"-", "_"}))
        self.assertEqual(resolve_media_hotkey("<shift>+<alt>+="), frozenset({"0", ")"}))
        self.assertEqual(resolve_media_hotkey("<shift>+<alt>+-"), frozenset({"-", "_"}))
        self.assertEqual(resolve_media_hotkey("<shift>+<alt>+subtract"), frozenset({"-", "_"}))

    def test_main_row_and_numpad_minus_both_arm(self):
        minus = resolve_media_hotkey("<shift>+<alt>+-")
        self.assertTrue(is_media_hotkey(Key(char="_"), minus))
        self.assertTrue(is_media_hotkey(Key(char="-"), minus))
        self.assertTrue(is_media_hotkey(Key(vk=MAIN_ROW_MINUS_VK), minus))
        self.assertTrue(is_media_hotkey(Key(vk=NUMPAD_MINUS_VK), minus))
        self.assertFalse(is_media_hotkey(Key(char="="), minus))
        self.assertFalse(is_media_hotkey(Key(char="+"), minus))
        zero = resolve_media_hotkey("<shift>+<alt>+0")
        self.assertTrue(is_media_hotkey(Key(char=")"), zero))
        self.assertTrue(is_media_hotkey(Key(vk=48), zero))
        self.assertFalse(is_media_hotkey(Key(vk=NUMPAD_MINUS_VK), zero))
        self.assertFalse(is_media_hotkey(Key(vk=MAIN_ROW_MINUS_VK), zero))

    def test_tray_listener_fires_for_both_minus_keys(self):
        QCoreApplication.instance() or QCoreApplication([])
        manager = HotkeyManager("<shift>+<alt>+-")
        fired = []
        manager.media_grab_triggered.connect(lambda: fired.append("media"))
        manager.history_triggered.connect(lambda: fired.append("history"))
        manager._on_key_press(keyboard.Key.shift_l)
        manager._on_key_press(keyboard.Key.alt_l)
        manager._on_key_press(Key(char="_", vk=MAIN_ROW_MINUS_VK))
        manager._on_key_press(Key(char="-", vk=NUMPAD_MINUS_VK))
        manager._on_key_press(Key(char="+"))
        self.assertEqual(fired, ["media", "media", "history"])


if __name__ == "__main__":
    unittest.main()
