import unittest

from src.core.media_hotkey import (
    CHROME_COMMAND,
    DEFAULT_SPEC,
    is_media_hotkey,
    resolve_media_hotkey,
)


class Key:
    def __init__(self, char=None, vk=None):
        self.char = char
        self.vk = vk


class MediaHotkeyTests(unittest.TestCase):
    def test_default_is_zero_and_history_equals_stays_put(self):
        self.assertEqual(DEFAULT_SPEC, "<shift>+<alt>+0")
        self.assertEqual(CHROME_COMMAND, "Alt+Shift+0")
        self.assertEqual(resolve_media_hotkey(None), frozenset({"0", ")"}))
        self.assertEqual(resolve_media_hotkey("<shift>+<alt>+="), frozenset({"0", ")"}))
        self.assertEqual(resolve_media_hotkey("<shift>+<alt>+-"), frozenset({"-", "_"}))

    def test_shift_changes_the_character_the_hook_sees(self):
        chars = resolve_media_hotkey("<shift>+<alt>+0")
        self.assertTrue(is_media_hotkey(Key(char=")"), chars))
        self.assertTrue(is_media_hotkey(Key(vk=48), chars))
        self.assertFalse(is_media_hotkey(Key(char="="), chars))
        self.assertFalse(is_media_hotkey(Key(char="+"), chars))
        minus = resolve_media_hotkey("<shift>+<alt>+-")
        self.assertTrue(is_media_hotkey(Key(char="_"), minus))
        self.assertTrue(is_media_hotkey(Key(vk=189), minus))


if __name__ == "__main__":
    unittest.main()
