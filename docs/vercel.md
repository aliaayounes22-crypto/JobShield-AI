# Vercel hosted demo (Hobby)

This optional deployment uses the existing v0.2.1 agent, WSGI protections, interface and verified evaluation results. It does not change the model prompt or holdout.

1. Import the private personal GitHub repository with Vercel's free Hobby plan. Choose the Flask framework and project root; the Python entrypoint is configured in pyproject.toml. Do not upgrade or add paid services.
2. Set the secret environment variables `GEMINI_API_KEY` (your current Gemini key) and `DEMO_ACCESS_CODE` (a separate random password, at least 20 characters). Enter these privately in Vercel; never commit them or share the Gemini key. Keep automatic system environment variables enabled.
3. Deploy and open the production HTTPS domain. Enter username `judge` and the demo password. Test the three synthetic examples and Evaluation. Share the URL and demo password privately with judges if allowed.
4. Verify the service works and record the actual deployment URL only after testing.

The app limits requests within each running instance; Vercel may scale/restart instances, so the throttle is not a global or financial cap. Use Gemini's free tier with billing disabled, monitor provider quotas, and revoke the key when no longer needed. Only use synthetic or fully redacted input. No hosted Future AGI tracing is claimed by this deployment.
