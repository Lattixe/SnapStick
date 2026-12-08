"""Desktop media-grab chord.

Shift+Alt+= stays the history toggle. Chrome and Brave extension commands
cannot bind `-`, so the tray app registers Shift+Alt+- itself (main-row and
numpad) and asks the extension to open the grab overlay. Alt+Shift+0 stays
the in-browser fallback.
"""

DEFAULT_SPEC = "<shift>+<alt>+-"
CHROME_COMMAND = "Alt+Shift+0"
# Windows virtual keys. pynput's low-level hook reports these on the key.
MAIN_ROW_MINUS_VK = 189  # VK_OEM_MINUS
NUMPAD_MINUS_VK = 109  # VK_SUBTRACT
DIGIT_ZERO_VK = 48

_SHIFT_CHARS = {
    "0": frozenset({"0", ")"}),
    "-": frozenset({"-", "_"}),
    "=": frozenset({"=", "+"}),
}


def hotkey_token(spec: str | None) -> str:
    text = (spec or "").strip().lower()
    if not text:
        return "-"
    token = text.split("+")[-1].strip().strip("<>")
    aliases = {"plus": "=", "equals": "=", "equal": "=", "minus": "-", "hyphen": "-", "zero": "0", "subtract": "-"}
    return aliases.get(token, token)


def resolve_media_hotkey(spec: str | None = None) -> frozenset:
    """Characters that should arm a grab while Shift and Alt are held.

    `=` is never returned: that chord belongs to the history panel.
    """
    token = hotkey_token(spec if spec is not None else DEFAULT_SPEC)
    if token in {"=", "+"}:
        token = "0"
    if token in _SHIFT_CHARS:
        return _SHIFT_CHARS[token]
    if len(token) == 1:
        return frozenset({token, token.upper()})
    return _SHIFT_CHARS["-"]


def is_media_hotkey(key, chars: frozenset) -> bool:
    character = getattr(key, "char", None)
    if character in chars:
        return True
    vk = getattr(key, "vk", None)
    if vk == DIGIT_ZERO_VK and ("0" in chars or ")" in chars):
        return True
    if ("-" in chars or "_" in chars) and vk in (MAIN_ROW_MINUS_VK, NUMPAD_MINUS_VK):
        return True
    return False
