"""Loopback HTTP interface for Caption Relay. Audio and captions stay in memory."""
import base64
import hashlib
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


EXTENSION = Path(__file__).resolve().parents[1] / "extension"
LANGUAGES = frozenset(json.loads((EXTENSION / "languages.json").read_text(encoding="utf-8")))
KEY = json.loads((EXTENSION / "manifest.json").read_text(encoding="utf-8"))["key"]
HEX_ID = hashlib.sha256(base64.b64decode(KEY, validate=True)).hexdigest()[:32]
ORIGIN = "chrome-extension://" + HEX_ID.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))
HOST, PORT = "127.0.0.1", 43175
MAX_BYTES = 6 * 16000 * 2


class EngineServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, models, port=PORT, defer_listen=False):
        self.models = models
        self.inference = threading.Lock()
        super().__init__((HOST, port), Handler, bind_and_activate=False)
        try:
            self.server_bind()
            if not defer_listen:
                self.server_activate()
        except BaseException:
            self.server_close()
            raise


class Handler(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, fmt, *args):
        # Captions, audio, and per-phrase request logs are never saved.
        pass

    def reply(self, status, data=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8") if data is not None else b""
        self.send_response(status)
        if self.headers.get("Origin") == ORIGIN:
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Caption-Relay")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self, extension_only=False):
        host = f"{HOST}:{self.server.server_port}"
        origin = self.headers.get("Origin")
        if self.headers.get("Host") != host or (origin != ORIGIN and (extension_only or origin is not None)):
            self.reply(403, {"error": "This request must come from the Caption Relay extension."})
            return False
        return True

    def do_GET(self):
        if not self.allowed():
            return
        if self.path == "/v1/health":
            self.reply(200, {"service": "caption-relay", "protocol": 1})
        else:
            self.reply(404, {"error": "Unknown endpoint."})

    def do_OPTIONS(self):
        if self.allowed(extension_only=True):
            self.reply(204)

    def do_POST(self):
        if not self.allowed(extension_only=True):
            return
        url = urlsplit(self.path)
        if url.path != "/v1/caption":
            self.reply(404, {"error": "Unknown endpoint."})
            return
        if self.headers.get("X-Caption-Relay") != "1" or self.headers.get_content_type() != "application/octet-stream":
            self.reply(415, {"error": "Expected mono 16 kHz, little-endian PCM16."})
            return
        language = parse_qs(url.query).get("source", [""])[0] or None
        if language and language not in "en pl ml hi de fr es pt it ru tr ar ja ko zh nl uk ta te bn kn ur sv fi da el cs hu ro sk bg he id vi th fa".split():
            self.reply(400, {"error": "Unsupported spoken language."})
            return
        targets = parse_qs(url.query).get("target", [])
        if len(targets) != 1 or targets[0] not in LANGUAGES:
            self.reply(400, {"error": "Unsupported subtitle language."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not (0 < length <= MAX_BYTES) or length % 2:
            self.reply(400, {"error": "Invalid PCM frame length."})
            return
        pcm = self.rfile.read(length)
        if len(pcm) != length:
            self.reply(400, {"error": "Incomplete audio request."})
            return
        if not self.server.inference.acquire(timeout=1):
            self.reply(429, {"error": "The engine is busy."})
            return
        try:
            result = self.server.models.caption(pcm, targets[0], language)
        except Exception as exc:
            print(f"Caption processing failed ({type(exc).__name__}): {exc}", flush=True)
            self.reply(500, {"error": "Caption processing failed. Check the engine window for details."})
            return
        finally:
            self.server.inference.release()
        try:
            self.reply(200, result)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # The user stopped or closed the desk during inference.


def main():
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    from models import CaptionModels

    # Reserve the port before loading weights so a second launch fails quickly.
    with EngineServer(None, defer_listen=True) as server:
        print("Preparing the local models. The first run downloads about 645 MB of weights.", flush=True)
        server.models = CaptionModels(LANGUAGES)
        server.server_activate()
        print("Ready. Open Caption Relay from a media tab in Chrome.\n"
              "Keep this window open. Press Ctrl+C to stop the engine.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
