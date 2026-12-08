"""Register the native browser bridge for this Windows user (no admin needed)."""
import base64
import hashlib
import json
from pathlib import Path
import sys
import winreg

ROOT = Path(__file__).resolve().parents[1]
HOST = "com.snapstick.capture"


def main():
    manifest = json.loads((ROOT / "browser-extension" / "manifest.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(base64.b64decode(manifest["key"])).hexdigest()[:32]
    extension_id = "".join(chr(ord("a") + int(char, 16)) for char in digest)
    install_dir = ROOT / "browser-host"
    install_dir.mkdir(exist_ok=True)
    launcher = install_dir / "launch.cmd"
    launcher.write_text(f'@echo off\n"{sys.executable}" "{ROOT / "scripts" / "browser_host.py"}" %*\n', encoding="utf-8")
    host_manifest = install_dir / (HOST + ".json")
    host_manifest.write_text(json.dumps({
        "name": HOST, "description": "SnapStick local capture and swipe-file bridge",
        "path": str(launcher), "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id}/"]
    }, indent=2), encoding="utf-8")
    for browser in (r"BraveSoftware\Brave-Browser", r"Google\Chrome", r"Microsoft\Edge"):
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\{browser}\NativeMessagingHosts\{HOST}") as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, str(host_manifest))
    print(f"Registered SnapStick browser bridge for extension {extension_id}")
    print(f"In brave://extensions or chrome://extensions enable Developer mode, choose Load unpacked, and select:\n{ROOT / 'browser-extension'}")
    print("If it is already loaded, click Reload on the SnapStick card.")
    print("Desktop hotkey is Shift+Alt+- (main-row minus and numpad minus). Enter saves, Esc cancels.")
    print("The grab saves the source file. A screenshot is only the fallback. Optional: yt-dlp or ffmpeg on PATH for HLS and YouTube/X/TikTok/Instagram.")
    print("Browser fallback stays Alt+Shift+0 at brave://extensions/shortcuts and chrome://extensions/shortcuts.")
    print("Shift+Alt+= still opens history. Swipe files default to Pictures\\SnapStick Swipe\\<date>\\.")


if __name__ == "__main__":
    main()
