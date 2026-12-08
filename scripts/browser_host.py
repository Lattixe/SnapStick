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


def main():
    if sys.platform == "win32":
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    path = None
    try:
        data = decode_capture(read_message(sys.stdin.buffer))
        with tempfile.NamedTemporaryFile(prefix="snapstick_web_", suffix=".png", delete=False) as output:
            path = Path(output.name)
            output.write(data)
        deliver(path)
        result = {"ok": True}
    except Exception as error:
        # Keep any written image on disk if delivery acknowledgement was lost.
        result = {"ok": False, "error": str(error)}
    payload = json.dumps(result).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(payload)) + payload)
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
