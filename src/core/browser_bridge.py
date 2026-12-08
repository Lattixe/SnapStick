"""Local, current-user-only IPC for browser screenshots; no HTTP server."""
import hashlib
import json
import os
from pathlib import Path
import tempfile

from PyQt6.QtCore import QObject, QTimer
from PyQt6.QtNetwork import QLocalServer, QLocalSocket

from src.core.swipe_store import configured_root, validate_swipe_png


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
    def __init__(self, import_capture, import_swipe=None, parent=None):
        super().__init__(parent)
        self.import_capture = import_capture
        self.import_swipe = import_swipe
        self.media_peers = []
        self.server = QLocalServer(self)
        self.server.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
        self.server.newConnection.connect(self._accept)
        if not self.server.listen(server_name()):
            raise RuntimeError("SnapStick is already running or its browser bridge could not start.")

    def start_media_grab(self):
        sent = 0
        for socket in list(self.media_peers):
            if socket.state() != QLocalSocket.LocalSocketState.ConnectedState:
                self._drop_peer(socket)
                continue
            socket.write(b'{"cmd":"start-media-grab"}\n')
            socket.flush()
            sent += 1
        return sent

    def _drop_peer(self, socket):
        if socket in self.media_peers:
            self.media_peers.remove(socket)

    def _accept(self):
        while self.server.hasPendingConnections():
            socket = self.server.nextPendingConnection()
            socket.buffer = bytearray()
            socket.done = False
            socket.persistent = False
            socket.readyRead.connect(lambda s=socket: self._read(s))
            socket.disconnected.connect(socket.deleteLater)
            timer = QTimer(self)
            timer.setSingleShot(True)
            timer.timeout.connect(socket.abort)
            socket._abort_timer = timer
            timer.start(10000)
            if socket.bytesAvailable():
                self._read(socket)

    def _read(self, socket):
        if socket.persistent:
            self._read_persistent(socket)
            return
        if socket.done:
            return
        socket.buffer.extend(bytes(socket.readAll()))
        if len(socket.buffer) > 262144:
            socket.abort()
            return
        if b"\n" not in socket.buffer:
            return
        line, _, rest = bytes(socket.buffer).partition(b"\n")
        socket.buffer = bytearray(rest)
        try:
            request = json.loads(line)
        except Exception as error:
            self._finish(socket, {"ok": False, "error": str(error)})
            return
        if request.get("role") == "media-listener":
            socket.persistent = True
            socket._abort_timer.stop()
            self.media_peers.append(socket)
            socket.disconnected.connect(lambda s=socket: self._drop_peer(s))
            socket.write(b'{"ok":true}\n')
            socket.flush()
            if socket.buffer:
                self._read_persistent(socket)
            return
        try:
            result = self._handle_one_shot(request)
        except Exception as error:
            result = {"ok": False, "error": str(error)}
        self._finish(socket, result)

    def _read_persistent(self, socket):
        socket.buffer.extend(bytes(socket.readAll()))
        if len(socket.buffer) > 262144:
            socket.abort()
            return
        while b"\n" in socket.buffer:
            line, _, rest = bytes(socket.buffer).partition(b"\n")
            socket.buffer = bytearray(rest)
            try:
                request = json.loads(line)
                if request.get("type") == "swipe-import":
                    result = self._handle_one_shot(request)
                    socket.write(json.dumps(result).encode() + b"\n")
                    socket.flush()
            except Exception as error:
                socket.write(json.dumps({"ok": False, "error": str(error)}).encode() + b"\n")
                socket.flush()

    def _handle_one_shot(self, request):
        if request.get("type") == "swipe-import":
            items = request.get("items") or []
            if not isinstance(items, list) or len(items) > 40:
                raise ValueError("Unexpected swipe import.")
            root = configured_root()
            paths = [str(validate_swipe_png(item["png"], root)) for item in items]
            if self.import_swipe:
                self.import_swipe(paths, request.get("summary") or "")
            return {"ok": True}
        path = validate_capture_path(request["path"])
        self.import_capture(str(path))
        return {"ok": True}

    def _finish(self, socket, result):
        socket.done = True
        socket.write(json.dumps(result).encode() + b"\n")
        socket.flush()
        socket.disconnectFromServer()
