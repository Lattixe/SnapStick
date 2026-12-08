"""Media-grab chord. Shift+Alt+= stays the history toggle.

The hyphen key is the physical neighbor of `=`, but Chromium's extension
commands cannot bind `-`, `+`, or `=`. `0` is the next key to the left and
is a legal command (`Alt+Shift+0`), so the same chord works in Chrome/Brave
and in the desktop hook.
"""

DEFAULT_SPEC = "<shift>+<alt>+0"
CHROME_COMMAND = "Alt+Shift+0"

_SHIFT_CHARS = {
    "0": frozenset({"0", ")"}),
    "-": frozenset({"-", "_"}),
    "=": frozenset({"=", "+"}),
}


def hotkey_token(spec: str | None) -> str:
    text = (spec or "").strip().lower()
    if not text:
        return "0"
    token = text.split("+")[-1].strip().strip("<>")
    aliases = {"plus": "=", "equals": "=", "equal": "=", "minus": "-", "hyphen": "-", "zero": "0"}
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
    return _SHIFT_CHARS["0"]


def is_media_hotkey(key, chars: frozenset) -> bool:
    character = getattr(key, "char", None)
    if character in chars:
        return True
    vk = getattr(key, "vk", None)
    if vk == 48 and ("0" in chars or ")" in chars):
        return True
    if vk == 189 and ("-" in chars or "_" in chars):
        return True
    return False
