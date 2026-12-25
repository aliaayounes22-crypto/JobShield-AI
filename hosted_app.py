"""Password-protected hosted demo using the unchanged JobShield model.
The local app.py stays unchanged. Use a single Gunicorn worker with threads.
"""
import base64
import binascii
from collections import deque
from hmac import compare_digest
import json
import os
from threading import Lock
from time import monotonic

from app import ROOT, ASSETS
from llm_agent import MODEL, AgentError, analyze_job_llm

MAX_BODY_BYTES = 160000
MAX_REQUESTS_PER_HOUR = 30
MIN_REQUEST_INTERVAL = 3
SECURITY_HEADERS = [
    ("Cache-Control", "no-store"),
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "no-referrer"),
    ("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),
    ("X-Frame-Options", "DENY"),
    ("Strict-Transport-Security", "max-age=31536000"),
]

def respond(start, status, body, content_type="application/json; charset=utf-8", extra=()):
    if not isinstance(body, bytes):
        body = json.dumps(body, ensure_ascii=False).encode("utf-8")
    start(status, [("Content-Type", content_type), ("Content-Length", str(len(body))), *SECURITY_HEADERS, *extra])
    return [body]

def make_app(api_key, access_code, hostname, analyzer=analyze_job_llm, clock=monotonic):
    if not api_key or not hostname or len(access_code) < 20:
        raise RuntimeError("Configure GEMINI_API_KEY, DEMO_ACCESS_CODE (20+ characters), and RENDER_EXTERNAL_HOSTNAME.")
    if "/" in hostname or ":" in hostname or any(c.isspace() for c in hostname):
        raise RuntimeError("Invalid deployment hostname.")
    expected_auth = ("judge:" + access_code).encode("utf-8")
    expected_origin = "https://" + hostname
    state_lock = Lock()
    call_lock = Lock()
    attempts = deque()

    def authenticated(environ):
        auth = environ.get("HTTP_AUTHORIZATION", "")
        scheme, _, encoded = auth.partition(" ")
        if scheme.lower() != "basic" or len(encoded) > 4096:
            return False
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            return False
        return compare_digest(raw, expected_auth)

    def application(environ, start_response):
        method = environ.get("REQUEST_METHOD", "")
        path = environ.get("PATH_INFO", "")
        def reply(status, obj, extra=()):
            return respond(start_response, status, obj, extra=extra)

        # Render's readiness check only; no credentials or model access.
        if method == "GET" and path == "/healthz":
            return reply("200 OK", {"status": "ok"})
        if environ.get("HTTP_HOST", "").lower() not in {hostname, hostname + ":443"}:
            return reply("403 Forbidden", {"error": "Invalid host."})
        if not authenticated(environ):
            return reply("401 Unauthorized", {"error": "Demo access required."}, [("WWW-Authenticate", 'Basic realm="JobShield demo", charset="UTF-8"')])

        if method == "GET":
            if path == "/api/status":
                return reply("200 OK", {"mode": "Gemini + Python validation", "model": MODEL, "hosted": True})
            item = ASSETS.get(path)
            if not item:
                return reply("404 Not Found", {"error": "Not found."})
            filename, mime = item
            try:
                body = (ROOT / filename).read_bytes()
            except OSError:
                return reply("404 Not Found", {"error": "File missing."})
            if path == "/":
                body = body.replace(b"Local workspace", b"Hosted judge demo")
                body = body.replace(
                    b"Text is sent to Gemini for analysis. Remove names, phone numbers, passwords and other private information first.",
                    b"Text is sent to Gemini for analysis. Use synthetic or fully redacted examples only; do not send personal or confidential data."
                )
            return respond(start_response, "200 OK", body, mime)
        if method != "POST" or path != "/api/analyze":
            return reply("404 Not Found", {"error": "Not found."})
        if environ.get("HTTP_ORIGIN") != expected_origin:
            return reply("403 Forbidden", {"error": "Cross-origin request denied."})
        if environ.get("CONTENT_TYPE", "").split(";")[0].strip().lower() != "application/json":
            return reply("415 Unsupported Media Type", {"error": "JSON required."})
        try:
            length = int(environ.get("CONTENT_LENGTH", "0") or "0")
        except ValueError:
            return reply("400 Bad Request", {"error": "Invalid request."})
        if not 1 <= length <= MAX_BODY_BYTES:
            return reply("413 Payload Too Large", {"error": "Message is too large or empty."})
        try:
            payload = json.loads(environ["wsgi.input"].read(length).decode("utf-8"))
            message = payload["message"]
            if not isinstance(message, str) or not message.strip() or len(message) > 20000:
                raise ValueError()
        except (ValueError, KeyError, TypeError, UnicodeError):
            return reply("400 Bad Request", {"error": "Enter a recruitment message of 1–20,000 characters."})
        if not call_lock.acquire(blocking=False):
            return reply("429 Too Many Requests", {"error": "Another analysis is running. Please wait."}, [("Retry-After", "3")])
        try:
            with state_lock:
                now = clock()
                while attempts and now - attempts[0] >= 3600:
                    attempts.popleft()
                if len(attempts) >= MAX_REQUESTS_PER_HOUR:
                    return reply("429 Too Many Requests", {"error": "Demo limit reached. Try again later."}, [("Retry-After", str(max(1, int(3600 - (now - attempts[0])))))])
                if attempts and now - attempts[-1] < MIN_REQUEST_INTERVAL:
                    return reply("429 Too Many Requests", {"error": "Please wait a few seconds before another analysis."}, [("Retry-After", "3")])
                attempts.append(now)
            try:
                result = analyzer(message, api_key, MODEL)
                return reply("200 OK", result)
            except AgentError:
                # Never expose provider credentials, provider response or raw exceptions.
                return reply("503 Service Unavailable", {"error": "Analysis temporarily unavailable. Try again later; no assessment was produced."})
            except Exception:
                return reply("500 Internal Server Error", {"error": "Analysis could not be completed. No assessment was produced."})
        finally:
            call_lock.release()
    return application

def from_env():
    """Gunicorn factory; configuration comes from secret environment variables."""
    return make_app(
        os.environ.get("GEMINI_API_KEY", "").strip(),
        os.environ.get("DEMO_ACCESS_CODE", ""),
        os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip().lower(),
    )
