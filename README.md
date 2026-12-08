<p align="center">
  <img src="assets/icon-large.png" alt="SnapStick Logo" width="128" height="128">
</p>

<h1 align="center">SnapStick</h1>

<p align="center">
  <strong>A lightweight Windows screenshot tool with sticky previews</strong>
</p>

<p align="center">
  Capture screen regions instantly and keep them floating on your desktop until you need them.
  <br>
  Drag and drop into any application, or copy with a single click.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows-blue?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/python-3.10+-green?style=flat-square" alt="Python">
  <img src="https://img.shields.io/badge/license-MIT-orange?style=flat-square" alt="License">
</p>

---

## Features

### Full Webpage Capture (Brave / Chrome / Edge)
Right-click anywhere on a normal webpage and choose **SnapStick — Snap full webpage**.
The full PNG is copied to your clipboard and appears in the same sticky preview and
history as a region capture. The extension icon also starts a capture.

One-time setup from this folder:

```powershell
python scripts/install_browser.py
```

Restart SnapStick, open `brave://extensions` (or `chrome://extensions` /
`edge://extensions`), enable **Developer mode**, choose **Load unpacked**, and select
the `browser-extension` folder. Keep that folder in place. No browser restart is needed.

The capture scrolls to load lazy images, waits briefly for fonts and images, returns
to the top, and renders one full-page PNG without browser chrome or repeated stitched
headers. It restores the original scroll position and temporary styles afterward.
Scroll-driven fade-in sections are held at their fully visible animation endpoint
during capture, then their normal animations are restored.
Screenshots stay local. The browser may briefly show its debugging banner during capture;
the debugger permission provides Chromium's full-page renderer. Close Developer Tools
if they prevent capture. Native messaging permits only this extension to send PNGs to
the desktop app; no web server or open network port is used.

If the desktop bridge is unavailable, the PNG is saved under `Downloads/SnapStick`
and a notification explains the handoff failure. Pages over 50,000 CSS pixels high,
80 megapixels, or 45 MB encoded PNG are rejected rather than silently cropped.
Infinite feeds, virtualized lists, inner scrolling panes, protected browser pages,
and videos may not produce a complete static capture. Cookie banners and page dialogs
remain as shown; dismiss them first if you do not want them in the image.

To remove the browser feature, remove the extension in the browser and delete the
`com.snapstick.capture` key under your user's `Software/<browser>/NativeMessagingHosts`
for BraveSoftware/Brave-Browser, Google/Chrome, and Microsoft/Edge.

### Instant Region Capture
Press `Shift + Alt + Backspace` anywhere to enter selection mode. Draw a rectangle around what you want to capture.

### Sticky Screenshots
Captured screenshots appear as floating windows in the bottom-right corner. They stay on top of other windows, perfect for referencing while you work.

### Auto-Copy to Clipboard
Every screenshot is automatically copied to your clipboard. Just press `Ctrl + V` to paste anywhere.

### Drag & Drop
Drag screenshots directly into:
- File Explorer (saves as PNG)
- Email clients
- Chat applications
- Design tools
- Any app that accepts images

### History Panel
Press `Shift + Alt + =` to open the history drawer. View, select, and manage all your recent screenshots.

**History features:**
- Click to select, `Ctrl + Click` to multi-select
- `Shift + Click` for range selection
- `Ctrl + A` to select all
- `Ctrl + C` to copy selected
- Drag multiple screenshots at once

### Smart Auto-Hide
Sticky screenshots automatically fade away after 8 seconds, keeping your desktop clean while preserving them in your history.

### System Tray
Runs quietly in your system tray. Right-click for quick access to:
- Take Screenshot
- History
- Clear All
- Start with Windows
- Quit

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Shift + Alt + Backspace` | Capture region |
| `Shift + Alt + =` | Toggle history panel |
| `Escape` | Cancel selection / Close history |
| `Ctrl + C` | Copy selected (in history) |
| `Ctrl + A` | Select all (in history) |
| `Double-click` | Copy screenshot (on sticky) |
| `Right-click` | Context menu (Copy / Close) |

---

## Installation

### Requirements
- Windows 10/11
- Python 3.10+

### Quick Start

```bash
# Clone the repository
git clone https://github.com/Lattixe/SnapStick.git
cd SnapStick

# Install dependencies
pip install -r requirements.txt

# Run the application
python main.py
```

### Dependencies
- **PyQt6** - Modern Qt GUI framework
- **mss** - Fast multi-monitor screenshot capture
- **pynput** - Global hotkey detection
- **Pillow** - Image processing

---

## Usage

1. **Start the app** - Run `python main.py` or the executable
2. **Take a screenshot** - Press `Shift + Alt + Backspace`
3. **Select region** - Click and drag to select the area
4. **Use the screenshot**:
   - Drag it into any application
   - Press `Ctrl + V` to paste (auto-copied)
   - Double-click to copy again
   - Right-click for options
5. **View history** - Press `Shift + Alt + =`

---

## Configuration

SnapStick starts with Windows by default. Toggle this in the system tray menu under "Start with Windows".

Screenshots are temporarily stored in your system's temp directory and cleaned up automatically.

---

## Building from Source

Browser regression check (requires Playwright and its Chromium browser):

```powershell
node tests/browser/scroll-reveal.mjs
```

`SNAPSTICK_PLAYWRIGHT_MODULE` and `SNAPSTICK_CHROMIUM` may point to an existing
Playwright module and Chromium executable instead of installing new copies.

To create a standalone executable:

```bash
pip install pyinstaller
pyinstaller --onefile --windowed --icon=resources/icon.ico main.py
```

---

## Contributing

Contributions are welcome! Feel free to:
- Report bugs
- Suggest features
- Submit pull requests

---

## License

MIT License - feel free to use this project however you'd like.

---

<p align="center">
  Made with Python and PyQt6
</p>

## Save full-resolution images

Right-click a sticky screenshot or history card and choose **Save As**, or press
**Ctrl+S** on a sticky screenshot or one selected history card. This preserves the
original PNG bytes when available and otherwise saves the retained full-size
image. Existing copy, drag, region capture, history, and full-webpage capture
remain available.

The additional [Browser Companion](browser-companion/README.md) can save the exact
image URL already delivered by a webpage or capture the full rendered image
rectangle below the viewport. Its folder is provided separately; installing or
loading it requires permission review. It does not replace the existing
`browser-extension` or native browser bridge.

A delivered file can still be a preview chosen by the website. Rendered PNGs
preserve the rendered page rectangle and do not recover details absent from the
page. The companion does not bypass login, payment, or browser screenshot
restrictions.
