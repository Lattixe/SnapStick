"""Local, current-user-only IPC for browser screenshots; no HTTP server."""
import hashlib
import json
import os
from pathlib import Path
import tempfile

from PyQt6.QtCore import QObject, QTimer
from PyQt6.QtNetwork import QLocalServer


def server_name():
    identity = os.environ.get("USERPROFILE", str(Path.home()))
    return "snapstick-browser-" + hashlib.sha256(identity.encode()).hexdigest()[:16]


def validate_capture_path(value):
    path = Path(value).resolve(strict=True)
    if path.parent != Path(tempfile.gettempdir()).resolve() or not path.name.startswith("snapstick_web_") or path.suffix != ".png":
        raise ValueError("Only SnapStick browser capture files are accepted.")
    if path.stat().st_size > 45 * 1024 * 1024:
        raise ValueError("Capture exceeds the 45 MB limit.")
    return path


class BrowserBridge(QObject):
    def __init__(self, import_capture, parent=None):
        super().__init__(parent)
        self.import_capture = import_capture
        self.server = QLocalServer(self)
        self.server.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
        self.server.newConnection.connect(self._accept)
        if not self.server.listen(server_name()):
            raise RuntimeError("SnapStick is already running or its browser bridge could not start.")

    def _accept(self):
        while self.server.hasPendingConnections():
            socket = self.server.nextPendingConnection()
            socket.buffer = bytearray()
            socket.done = False
            socket.readyRead.connect(lambda s=socket: self._read(s))
            socket.disconnected.connect(socket.deleteLater)
            QTimer.singleShot(10000, socket.abort)
            if socket.bytesAvailable():
                self._read(socket)

    def _read(self, socket):
        if socket.done:
            return
        socket.buffer.extend(bytes(socket.readAll()))
        if len(socket.buffer) > 4096:
            socket.abort()
            return
        if b"\n" not in socket.buffer:
            return
        socket.done = True
        try:
            request = json.loads(socket.buffer.split(b"\n", 1)[0])
            path = validate_capture_path(request["path"])
            self.import_capture(str(path))
            result = {"ok": True}
        except Exception as error:
            result = {"ok": False, "error": str(error)}
        socket.write(json.dumps(result).encode() + b"\n")
        socket.flush()
        socket.disconnectFromServer()
