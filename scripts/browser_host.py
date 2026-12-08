"""Chromium native messaging host. stdout is reserved for framed JSON."""
import base64
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
MAX_MESSAGE = 64 * 1024 * 1024
MAX_PIXELS = 80_000_000


def read_exact(stream, size):
    chunks = bytearray()
    while len(chunks) < size:
        chunk = stream.read(size - len(chunks))
        if not chunk:
            raise ValueError("Incomplete native message.")
        chunks.extend(chunk)
    return bytes(chunks)


def read_message(stream):
    length = struct.unpack("<I", read_exact(stream, 4))[0]
    if length > MAX_MESSAGE:
        raise ValueError("Native message is too large.")
    return json.loads(read_exact(stream, length))


def decode_capture(request):
    from PIL import Image
    if not isinstance(request, dict) or request.get("type") != "capture":
        raise ValueError("Unsupported request.")
    data = base64.b64decode(request["png"], validate=True)
    if len(data) > 45 * 1024 * 1024:
        raise ValueError("Capture exceeds the 45 MB limit.")
    with Image.open(io.BytesIO(data)) as image:
        if image.format != "PNG" or image.width * image.height > MAX_PIXELS:
            raise ValueError("Expected a PNG of at most 80 megapixels.")
        image.verify()
    return data


_WRITE_LOCK = threading.Lock()


def write_result(result):
    payload = json.dumps(result).encode()
    with _WRITE_LOCK:
        sys.stdout.buffer.write(struct.pack("<I", len(payload)) + payload)
        sys.stdout.buffer.flush()


def launch_app():
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    exe = str(pythonw if pythonw.exists() else Path(sys.executable))
    kwargs = {}
    if sys.platform == "win32":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    subprocess.Popen([exe, str(ROOT / "main.py")], cwd=ROOT, **kwargs)


def connect_app(start=True):
    from PyQt6.QtCore import QCoreApplication
    from PyQt6.QtNetwork import QLocalSocket
    from src.core.browser_bridge import server_name
    QCoreApplication.instance() or QCoreApplication([])
    socket = QLocalSocket()
    socket.connectToServer(server_name())
    if socket.waitForConnected(500):
        return socket
    if not start:
        raise RuntimeError("SnapStick is not running.")
    launch_app()
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        socket.abort()
        socket.connectToServer(server_name())
        if socket.waitForConnected(250):
            return socket
        time.sleep(0.1)
    raise RuntimeError("SnapStick did not start. Run main.py with its Python dependencies installed.")


def transact(socket, payload, timeout=15):
    socket.write(json.dumps(payload).encode() + b"\n")
    socket.flush()
    reply = bytearray()
    deadline = time.monotonic() + timeout
    while b"\n" not in reply and time.monotonic() < deadline:
        if socket.bytesAvailable() or socket.waitForReadyRead(500):
            reply.extend(bytes(socket.readAll()))
        if len(reply) > 65536:
            raise RuntimeError("Invalid SnapStick reply.")
    if b"\n" not in reply:
        raise RuntimeError("SnapStick did not confirm the capture.")
    result = json.loads(reply.split(b"\n", 1)[0])
    if not result.get("ok"):
        raise RuntimeError(result.get("error", "Could not import the capture."))
    return result


def publish_swipe(result):
    previews = result.get("previews") or []
    if not previews:
        return
    try:
        socket = connect_app(start=True)
        transact(socket, {
            "type": "swipe-import",
            "items": [{"png": path} for path in previews],
            "summary": f"Saved {result.get('count', 0)} swipe item(s) to {result.get('folder', '')}",
        })
        socket.disconnectFromServer()
    except Exception:
        return


def handle_swipe(request):
    from src.core.swipe_store import configured_root, save_batch
    result = save_batch(configured_root(), request)
    publish_swipe(result)
    return {
        "ok": True,
        "folder": result["folder"],
        "count": result["count"],
        "errors": result["errors"],
        "screenshotFallbacks": result.get("screenshotFallbacks", 0),
    }


def deliver(path):
    from PyQt6.QtCore import QCoreApplication
    from PyQt6.QtNetwork import QLocalSocket
    from src.core.browser_bridge import server_name
    app = QCoreApplication.instance() or QCoreApplication([])
    socket = QLocalSocket()
    socket.connectToServer(server_name())
    if not socket.waitForConnected(500):
        pythonw = Path(sys.executable).with_name("pythonw.exe")
        subprocess.Popen([str(pythonw), str(ROOT / "main.py")], cwd=ROOT,
                         creationflags=subprocess.CREATE_NO_WINDOW)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            socket.abort()
            socket.connectToServer(server_name())
            if socket.waitForConnected(250):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("SnapStick did not start. Run main.py with its Python dependencies installed.")
    socket.write(json.dumps({"path": str(path)}).encode() + b"\n")
    socket.flush()
    reply = bytearray()
    deadline = time.monotonic() + 15
    while b"\n" not in reply and time.monotonic() < deadline:
        if socket.bytesAvailable() or socket.waitForReadyRead(500):
            reply.extend(bytes(socket.readAll()))
        if len(reply) > 4096:
            raise RuntimeError("Invalid SnapStick reply.")
    if b"\n" not in reply:
        raise RuntimeError("SnapStick did not confirm the capture.")
    result = json.loads(reply.split(b"\n", 1)[0])
    if not result.get("ok"):
        raise RuntimeError(result.get("error", "Could not import the capture."))


def dispatch(request):
    if not isinstance(request, dict):
        raise ValueError("Unsupported request.")
    kind = request.get("type")
    if kind == "capture":
        data = decode_capture(request)
        with tempfile.NamedTemporaryFile(prefix="snapstick_web_", suffix=".png", delete=False) as output:
            output.write(data)
            path = Path(output.name)
        deliver(path)
        return {"ok": True}
    if kind == "swipe":
        return handle_swipe(request)
    raise ValueError("Unsupported request.")


def serve_listener():
    """Keep the native port open. Qt stays on this thread; stdin is read beside it."""
    import queue
    from PyQt6.QtCore import QCoreApplication
    from PyQt6.QtNetwork import QLocalSocket
    from src.core.browser_bridge import server_name
    pending = queue.Queue()

    def read_followups():
        while True:
            try:
                pending.put(read_message(sys.stdin.buffer))
            except ValueError as error:
                pending.put(error if "Incomplete" not in str(error) else None)
                return
            except Exception as error:
                pending.put(error)
                return

    threading.Thread(target=read_followups, daemon=True).start()
    QCoreApplication.instance() or QCoreApplication([])
    socket = None
    buf = bytearray()
    while True:
        while True:
            try:
                item = pending.get_nowait()
            except queue.Empty:
                break
            if item is None:
                return
            if isinstance(item, Exception):
                write_result({"ok": False, "error": str(item)})
                continue
            try:
                write_result(dispatch(item))
            except Exception as error:
                write_result({"ok": False, "error": str(error)})
        connected = socket is not None and socket.state() == QLocalSocket.LocalSocketState.ConnectedState
        if not connected:
            socket = QLocalSocket()
            socket.connectToServer(server_name())
            if not socket.waitForConnected(200):
                socket = None
                time.sleep(0.3)
                continue
            buf = bytearray()
            socket.write(json.dumps({"role": "media-listener"}).encode() + b"\n")
            socket.flush()
        if socket.bytesAvailable() or socket.waitForReadyRead(200):
            buf.extend(bytes(socket.readAll()))
            if len(buf) > 65536:
                socket.abort()
                socket = None
                continue
            while b"\n" in buf:
                line, _, rest = buf.partition(b"\n")
                buf = bytearray(rest)
                try:
                    message = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if message.get("cmd") == "start-media-grab":
                    write_result({"type": "start-media-grab"})


def main():
    if sys.platform == "win32":
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    try:
        request = read_message(sys.stdin.buffer)
    except Exception as error:
        write_result({"ok": False, "error": str(error)})
        return
    if isinstance(request, dict) and request.get("type") == "listen":
        write_result({"ok": True, "role": "listener"})
        serve_listener()
        return
    try:
        write_result(dispatch(request))
    except Exception as error:
        # Keep any written image on disk if delivery acknowledgement was lost.
        write_result({"ok": False, "error": str(error)})


if __name__ == "__main__":
    main()
