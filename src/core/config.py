import json
import os
from pathlib import Path


class Config:
    DEFAULT_CONFIG = {
        "hotkey": "<shift>+<alt>+<backspace>",
        "media_grab_hotkey": "<shift>+<alt>+0",
        "swipe_folder": "",
        "max_thumbnail_width": 300,
        "margin": 20,
        "gap": 10,
    }

    def __init__(self):
        self.config_dir = Path(os.environ.get("APPDATA", "")) / "SnapStick"
        self.config_file = self.config_dir / "config.json"
        self._config = self.DEFAULT_CONFIG.copy()
        self._load()

    def _load(self):
        if self.config_file.exists():
            try:
                with open(self.config_file, "r") as f:
                    loaded = json.load(f)
                    self._config.update(loaded)
            except Exception:
                pass

    def save(self):
        self.config_dir.mkdir(parents=True, exist_ok=True)
        with open(self.config_file, "w") as f:
            json.dump(self._config, f, indent=2)

    def get(self, key, default=None):
        return self._config.get(key, default)

    def set(self, key, value):
        self._config[key] = value
        self.save()
