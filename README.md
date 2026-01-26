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

### Instant Region Capture
Press `Shift + Alt + Backspace` anywhere to enter selection mode. Draw a rectangle around what you want to capture.

<p align="center">
  <img src="assets/screenshots/region-select.png" alt="Region Selection" width="600">
</p>

### Sticky Screenshots
Captured screenshots appear as floating windows in the bottom-right corner. They stay on top of other windows, perfect for referencing while you work.

<p align="center">
  <img src="assets/screenshots/sticky-preview.png" alt="Sticky Preview" width="400">
</p>

### Auto-Copy to Clipboard
Every screenshot is automatically copied to your clipboard. Just press `Ctrl + V` to paste anywhere.

### Drag & Drop
Drag screenshots directly into:
- File Explorer (saves as PNG)
- Email clients
- Chat applications
- Design tools
- Any app that accepts images

<p align="center">
  <img src="assets/screenshots/drag-drop.png" alt="Drag and Drop" width="500">
</p>

### History Panel
Press `Shift + Alt + =` to open the history drawer. View, select, and manage all your recent screenshots.

<p align="center">
  <img src="assets/screenshots/history-panel.png" alt="History Panel" width="300">
</p>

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

<p align="center">
  <img src="assets/screenshots/tray-menu.png" alt="System Tray Menu" width="200">
</p>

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
git clone https://github.com/yourusername/SnapStick.git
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
