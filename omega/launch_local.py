"""Start the isolated local Omega demo; the API key is never written to disk."""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from llm_agent import AgentError, read_key


def main():
    if not (ROOT / "omega/node_modules/@future-agi/omega-core/package.json").is_file():
        sys.exit("Install dependencies first: npm ci --prefix omega")
    try:
        key = read_key()
    except AgentError as exc:
        sys.exit(str(exc))
    env = dict(os.environ, GEMINI_API_KEY=key, PYTHON=sys.executable)
    try:
        return subprocess.call(["node", str(ROOT / "omega/server.mjs")], cwd=ROOT, env=env)
    except FileNotFoundError:
        sys.exit("Install Node.js 22.18+ and retry.")
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
