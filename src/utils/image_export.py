"""Save captures without exporting their scaled UI thumbnails."""
from pathlib import Path

from PyQt6.QtCore import QIODevice, QSaveFile, QStandardPaths
from PyQt6.QtGui import QPixmap
from PyQt6.QtWidgets import QFileDialog, QMessageBox, QWidget


def save_capture(pixmap: QPixmap, source_path: str | None, destination: str) -> None:
    """Atomically copy original PNG bytes, or encode the full pixmap if missing.

    Existing but unreadable captures are reported rather than silently replaced.
    QSaveFile keeps an existing destination intact if writing fails.
    """
    data = None
    if source_path:
        try:
            data = Path(source_path).read_bytes()
        except FileNotFoundError:
            pass
    if data is None and pixmap.isNull():
        raise OSError("The original screenshot is no longer available.")

    output = QSaveFile(destination)
    if not output.open(QIODevice.OpenModeFlag.WriteOnly):
        raise OSError(output.errorString())
    try:
        if data is not None:
            if output.write(data) != len(data):
                raise OSError(output.errorString())
        elif not pixmap.save(output, "PNG"):
            raise OSError("Could not encode the full-resolution screenshot as PNG.")
        if not output.commit():
            raise OSError(output.errorString())
    except Exception:
        output.cancelWriting()
        # Close and discard now: an exception traceback can retain the object
        # and otherwise leave its temporary file locked on Windows.
        output.commit()
        raise


def save_capture_as(parent: QWidget, pixmap: QPixmap, source_path: str | None) -> bool:
    """Ask for a PNG destination with native overwrite confirmation."""
    folder = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.PicturesLocation)
    name = Path(source_path).name if source_path else "snapstick.png"
    dialog = QFileDialog(parent, "Save full-resolution screenshot")
    dialog.setAcceptMode(QFileDialog.AcceptMode.AcceptSave)
    dialog.setNameFilter("PNG image (*.png)")
    dialog.setDefaultSuffix("png")
    dialog.selectFile(str(Path(folder or str(Path.home())) / name))
    if dialog.exec() != QFileDialog.DialogCode.Accepted:
        return False
    destination = dialog.selectedFiles()[0]
    # Do not silently write PNG data under a misleading JPEG extension.
    if Path(destination).suffix.lower() != ".png":
        QMessageBox.warning(parent, "Use a PNG filename", "Save with a .png extension to preserve screenshot quality.")
        return False
    try:
        save_capture(pixmap, source_path, destination)
    except OSError as error:
        QMessageBox.warning(parent, "Could not save screenshot", str(error))
        return False
    return True
