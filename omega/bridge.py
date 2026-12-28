"""Private JSON-over-stdio adapter to the frozen JobShield Python functions."""
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from llm_agent import AgentError, MODEL, validate_message, request_indicators, build_report
from resume_evaluation import retryable


def main():
    # JSON-over-stdio is always UTF-8, independent of Windows console code pages.
    op = None
    try:
        data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        op, message = data["op"], data["message"]
        validate_message(message)
        if op == "validate":
            out = {"message": message}
        elif op == "extract":
            key = os.environ.get("GEMINI_API_KEY", "").strip()
            if not key:
                return {"ok": False, "code": "missing_key", "retryable": False}
            out = request_indicators(message, key, MODEL)
        elif op == "report":
            out = build_report(message, data["detection"])
        else:
            return {"ok": False, "code": "invalid_operation", "retryable": False}
        return {"ok": True, "value": out}
    except AgentError as exc:
        return {"ok": False, "code": "temporary_provider_error" if retryable(exc)
                else ("invalid_assessment" if op == "report" else "analysis_rejected"),
                "retryable": op == "extract" and retryable(exc)}
    except (ValueError, KeyError, TypeError, UnicodeError):
        return {"ok": False, "code": "invalid_assessment", "retryable": False}
    except Exception:
        return {"ok": False, "code": "bridge_failed", "retryable": False}


if __name__ == "__main__":
    sys.stdout.buffer.write((json.dumps(main(), ensure_ascii=False) + "\n").encode("utf-8"))
