"""Vercel host adapter; does not change the frozen classifier or local UI."""
import os
from threading import Lock

from hosted_app import make_app, respond
from llm_agent import analyze_job_llm

def make_gateway(env, analyzer=analyze_job_llm):
    # Trust only deployment hostnames injected by Vercel, not arbitrary Host headers.
    allowed = {
        env.get(name, "").strip().lower()
        for name in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL", "VERCEL_BRANCH_URL")
    } - {""}
    if not allowed or any("/" in h or ":" in h or any(c.isspace() for c in h) for h in allowed):
        raise RuntimeError("Missing or invalid Vercel hostname configuration.")
    canonical = env.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip().lower() or sorted(allowed)[0]
    protected = make_app(
        env.get("GEMINI_API_KEY", "").strip(),
        env.get("DEMO_ACCESS_CODE", ""),
        canonical, analyzer=analyzer,
    )

    def gateway(environ, start):
        host = environ.get("HTTP_HOST", "").lower().removesuffix(":443")
        if host not in allowed:
            return respond(start, "403 Forbidden", {"error": "Invalid host."})
        # Preserve the existing same-origin check for each allowed HTTPS alias.
        if environ.get("REQUEST_METHOD") == "POST" and environ.get("HTTP_ORIGIN") != "https://" + host:
            return respond(start, "403 Forbidden", {"error": "Cross-origin request denied."})
        normalized = dict(environ, HTTP_HOST=canonical)
        if environ.get("HTTP_ORIGIN") == "https://" + host:
            normalized["HTTP_ORIGIN"] = "https://" + canonical
        return protected(normalized, start)
    return gateway

_lock = Lock()
_gateway = None

def application(environ, start):
    """Initialize only at runtime, so build-time secret availability is not required."""
    global _gateway
    if _gateway is None:
        with _lock:
            if _gateway is None:
                try:
                    _gateway = make_gateway(os.environ)
                except RuntimeError:
                    return respond(start, "503 Service Unavailable", {"error": "Demo configuration is incomplete."})
    return _gateway(environ, start)
