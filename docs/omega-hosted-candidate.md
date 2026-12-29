# Isolated hosted Omega candidate (Track 1)

The existing Vercel production app, original classifier, prompt, benchmark datasets,
stored predictions and Future AGI metrics are not changed. This candidate must be
validated before changing the original submission or merging.

## Deployment on Render + Upstash Redis
1. Create a separate Upstash Redis database on the Free Tier, preferably Frankfurt.
   Keep eviction off; do not attach payment details for this experiment. In Details
   locate the REST URL and full read/write REST token (not the read-only token).
2. On Render, create a **new Web Service** from this repository.
   Name: `jobshield-omega` (or a unique alternative), branch:
   `feature/omega-durable-agent`, runtime: **Docker**, region: Frankfurt,
   instance plan: **Free**. Leave Root Directory blank; Dockerfile Path:
   `./omega/Dockerfile`; Docker Build Context Directory: `.`.
   Health Check Path: `/healthz`. Do not override the Docker command.
3. In Render Environment Variables privately set the following. Never commit
   credentials or paste them into screenshots/chat:
   - `GEMINI_API_KEY`: Gemini API key from Google AI Studio.
   - `DEMO_ACCESS_CODE`: password at least 20 characters, used with username `judge`.
   - `UPSTASH_REDIS_REST_URL`: HTTPS Redis REST URL (not TCP redis:// endpoint).
   - `UPSTASH_REDIS_REST_TOKEN`: full REST token, not readonly.
   Render supplies `PORT` and `RENDER_EXTERNAL_HOSTNAME`.
4. Deploy only the new service. Keep its URL separate from the existing Vercel link.
   Open in a fresh browser, authenticate, and use only synthetic/redacted messages.
   Render Free may take a minute or longer to wake after inactivity, and availability
   is not guaranteed. No persistent local disk is required. Free-tier quotas apply.

## Durable design
The official Omega runner and existing Python bridge are shared with the local
prototype. Hosted jobs store the native workflow checkpoint AND the Omega activity
journal in a durable Redis record. Redis compare-and-set updates fence stale
workers; a 90-second renewable lease identifies the active worker. Killing a
worker releases its lease when the supervisor observes exit; if the container
itself stops, recovery is available after the lease expires. Browser cookie
ownership plus Basic authentication restrict job access. Only synthetic/redacted
text is permitted; checkpoint/job/journal are deleted together by Delete or expire
24 hours after creation. Provider retention is separate. Global job quota is 40
per UTC day and extraction attempts are capped at five per job; free capacity is
not unlimited. Remote storage failures fail closed.
 
## Acceptance test (must be run online)
- Start a new synthetic Arabic or English message with "Pause after extraction"
  selected. Note the job ID, Checkpoint 2, and extraction attempts = 1.
- Refresh and verify the same saved job. Restart the **candidate service only** from
  Render and wait for it to become available. Reopen in the same browser session.
- Resume; the same job must reach Checkpoint 4 / Completed with extraction attempts
  still 1, and show the normal evidence-backed risk report.
- Separately disable automatic pause, start a new job and click Interrupt worker
  if it is actively running. Resume after the interruption; if stopped before
  extraction was saved it can legitimately repeat the provider call. A post-
  extraction checkpoint must not redo the completed extraction. Delete the job.
- Check existing evaluation page and high, medium, low examples; document actual
  results. Review privacy and authentication from an independent browser.

## Test evidence and limits
`npm ci --prefix omega` then `npm test --prefix omega` runs 16 tests:
11 original Omega tests plus 5 hosted-adapter tests. The latter use a Redis REST
contract double, including actual SIGKILL of a separate worker and successful
resume in another process with an unchanged extraction count. It does NOT prove
live Upstash connectivity or Render Docker deployment. 33 original Python tests
and the trusted-source JS test also passed. The original 12 development and 8
holdout saved reports replayed identically; this is saved-output regression, not
fresh inference. See local live Gemini recovery evidence in
`reports/omega/local_recovery_2026-12-28.md`.
 
A provider request interrupted before its journaled result/checkpoint is saved
may be repeated. This is checkpoint recovery, not an exactly-once guarantee for
an in-flight external request. This candidate is not a guaranteed always-on
production service and cannot verify employers or guarantee job safety.
