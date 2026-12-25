# Hosted demo on Render (optional)

Local use remains `python app.py`. The hosted entry point is separate so the frozen prompt, validator and dataset are preserved.

1. Sign into https://dashboard.render.com/ using GitHub. Use New > Blueprint and connect this repository (main branch).
2. Review the Blueprint plan. It must specify the Free web service; do not approve paid resources or enable billing. This config has no database/storage.
3. Enter your Gemini API key privately in the Render variable prompt labeled `GEMINI_API_KEY`. Render generates `DEMO_ACCESS_CODE` automatically. The code is a separate password, not your API key.
4. Deploy. Copy your assigned HTTPS URL from the service dashboard. Retrieve the generated demo code in the service's Environment panel privately.
5. Visit the assigned URL. At the browser login prompt enter username `judge` and the generated demo code as password.
6. Test synthetic examples at all three risk levels and open Evaluation. Share the demo access code privately with judges if the submission rules permit; never share the Gemini API key or commit the code. The URL alone does not grant access.

If Blueprint is unavailable, create a Web Service from the GitHub repository with Python runtime, Free instance, main branch, build command `python -m pip install -r requirements_hosted.txt`, and start command `gunicorn --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 90 "hosted_app:from_env()"`. Set health check path `/healthz`. Set the two secrets in the Environment section. For a manual setup generate a long random demo password (20+ characters).

The hosted demo uses the same UI with a hosted status label, Gemini API server-side, and a protected access gate. Use only synthetic or fully redacted examples. The app intentionally does not store request bodies. Render terminates HTTPS; do not use a plain HTTP credential flow. One worker permits one analysis at a time and at most 30 attempted analyses per rolling hour, with a three-second spacing. The in-memory quota resets if the process restarts; it is not a billing cap. Keep the Gemini project on its free tier, monitor usage, and revoke access when no longer needed. Render Free instances may sleep and take time to wake; it is a demo, not a production service.

Offline WSGI tests cover access gating, asset responses, host/origin validation, error handling, limits, and valid output. Actual Render build and live model calls on the hosted URL still require the owner's account credentials and verification.
