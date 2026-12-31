# Vercel hosted Omega candidate (no Render/card dependency)

This independently deployable candidate is kept on `feature/omega-vercel-candidate`.
Do not link it to the existing production JobShield AI project or merge it into
main before live validation and owner approval.

Vercel's documented Container Runtime is beta and available on all plans
(https://vercel.com/docs/functions/runtimes/container). The owner's existing
Hobby account avoids the Render account-verification blocker. Free-tier quotas,
beta availability and account policy still apply; do not add a payment method,
start a paid trial, upgrade, or enable billable add-ons. The Docker image bundles
the same pinned Omega SDK, original Python code, and existing UI. The Upstash
database already created for the candidate is reusable.

## Deployment from Windows CMD (no Git required)
1. Download the **branch ZIP**, extract it to a fresh directory. Open CMD in
   the directory containing `Dockerfile.vercel`, `vercel.json` and `omega`.
2. `npx vercel@latest login` (sign into the existing Hobby account).
3. `npx vercel@latest link`. When linking, select the existing Hobby personal
   scope, **do not link to an existing project**, and name the new project
   `jobshield-omega-candidate` (or another unused name). Confirm the root
   directory is the extracted directory. Stop if a card or paid plan is required.
4. Open the **new candidate project's** dashboard → Settings → Environment
   Variables. Add for Production (and Preview only if needed):
   - `GEMINI_API_KEY`: the owner's newly created key, never paste in chat/repo.
   - `DEMO_ACCESS_CODE`: a new strong 20+ character candidate-only password.
   - `UPSTASH_REDIS_REST_URL`: the existing database's HTTPS REST URL.
   - `UPSTASH_REDIS_REST_TOKEN`: existing write-capable REST token.
   - `PORT`: `8080`. Vercel routes to this container port.
   Enable automatic system environment variables: the server validates the
   hostname against Vercel's deployment/production/branch URLs. If necessary,
   set `JOBSHIELD_HOSTNAME` to the exact candidate hostname without scheme.
5. Confirm the candidate's framework is **Container**; the branch's
   `Dockerfile.vercel` plus `vercel.json` specify it. 
   `npx vercel@latest deploy --prod` from the **newly linked candidate**
   directory. This production deployment is only for the new isolated Vercel
   project, not the original JobShield AI production URL.
6. Wait for Ready. Open the candidate's new URL and sign in as `judge` with
   the candidate password. No credentials should appear in screenshots.

## Request-bound durable workflow

Unlike a persistent Render web service, Vercel can scale containers to zero and
cancel requests. Job creation saves a queued ID before a separate execution
request starts a worker. The execution request remains open until the actual
Omega child process exits. The browser independently polls Upstash-backed
status. Workers receive fenced renewable leases and a 95-second request budget;
a disconnected request can terminate its worker, and stale leases expire in
90 seconds. Remote journals and checkpoints are never dependent on container disk.
The original pause, manual interrupt, resume, risk report, source links and
frozen evaluation page are retained. A judge-only checkbox terminates the
actual worker (SIGKILL) immediately after the saved extraction checkpoint, so
the interruption is reproducible. A distributed interrupt flag also lets one
container stop a worker on another container. After a hard interruption the
same ID resumes through Omega's native checkpoint/journal, not a fake sleep
or restart from scratch. An in-flight, not-yet-journaled provider request can
repeat. Real-world online testing is required before claiming cloud success.

## Acceptance
Use synthetic or fully redacted messages only. Check consent. Select
**Terminate worker after saved extraction (judge test)**; start a fresh analysis.
The panel should show Interrupted, Checkpoint 2, one extraction attempt. Refresh
or wait for a new container, then click Resume. The same job ID should reach
Completed, Checkpoint 4, one extraction attempt and a full risk report. Test
pause/resume, real manual interruption while running, delete, and original
evaluation page separately. Do not use holdout messages to tune the model.

## Verification status
Local: 11 original Omega/local tests passed after the request-bound server
changes; seven hosted-adapter tests passed, including real child SIGKILL at
the saved boundary, new instance resume, unchanged extraction count, and a
distributed interruption flag test. Tests use a Redis REST contract double
and fixture Gemini detections where required. The 33 original Python tests
and one trusted-source JS test passed. The frozen 12 development and eight
holdout saved results replay identically. The live local Windows Gemini recovery proof is documented separately.

### Live hosted acceptance — December 29, 2026

The project owner deployed the candidate source `32ecb21706a96f33e07989866f813f6b32321fb3` to a separate Vercel Hobby project using Upstash Redis Free. Vercel CLI reported **Ready in 32s**. The owner provided screenshots of the hosted UI at each stage.

- Demo: https://jobshield-omega-candidate.vercel.app/
- Synthetic Arabic test input: "مطلوب دفع رسوم تسجيل بقيمة 300 جنيه قبل مقابلة العمل."
- Test selection: **Terminate worker after saved extraction (judge test)**, with the pause option disabled.

| Observed UI result | After forced-interruption test | After Resume |
| --- | --- | --- |
| Job ID | ae308bd1… | ae308bd1… (same ID) |
| Status | Interrupted | Completed |
| Saved checkpoint | 2 | 4 |
| Gemini extraction attempts | 1 | 1 |
| Risk report | Pending | High risk; one high-severity upfront-payment indicator |

The completed report displayed the original Arabic evidence, trusted ILO/FTC guidance, employer verification abstention and recommended safe next steps. The screenshots demonstrate successful hosted interruption/recovery at the saved extraction boundary without a second recorded Gemini extraction. The actual worker-kill implementation was separately exercised by the local adapter tests; the hosted process signal and container identity were not independently inspected in live runtime logs. This is one successful end-to-end hosted acceptance case, not a claim of universal exactly-once execution or a new evaluation score.

A separate local HTTP smoke check with a dummy access code, no provider key and no remote calls passed health/auth, the Evaluation/How it works page sections, and frozen metrics serving (12/12 dev and 8/8 holdout risk labels). Historical evaluation results remain unchanged. The project owner's additional hosted screenshots show the Evaluation and How it works pages rendered successfully. Live ordinary pause/resume, manual interrupt/resume, deletion, fresh synthetic risk cases, and independent judge login are separate acceptance checks and remain pending.

The original production project and main branch remain unchanged. No paid plan or card was required for this deployment. Free-tier service limits still apply.

### Independent public repository verification — December 31, 2026

A clean local copy of the public `feature/omega-vercel-candidate` snapshot at `5bb89608538936561f451ab18abae9b231b77639` was checked against all 76 Git blob hashes. Fresh `npm ci --prefix omega` succeeded. Pinned Omega SDK and memory packages were version 1.7.0. The following tests passed:

| Test suite | Passed |
| --- | ---: |
| `python -m unittest -v` | 33/33 |
| `node --test test_trusted_sources.js` | 1/1 |
| `npm test --prefix omega` | 18/18 |
| **Total** | **52/52** |

Twenty saved development/holdout reports replayed identically. Tests use fixture detections and a Redis REST contract double as described above; no claim of a fresh live model accuracy score or independent Docker build. The public hosted `/healthz` response was `{"ok":true}`. Protected application routes require the candidate judge credentials. Full authenticated live acceptance remains pending.

### Remaining acceptance checklist

- [ ] Ordinary Pause, refresh, Resume; same job ID, checkpoint 2 to 4, one recorded extraction.
- [ ] Manual Interrupt worker during execution, then Resume; verify the same job completes, allowing another attempt only when the extraction was not saved.
- [ ] Delete a test job and verify it cannot be resumed after reload.
- [ ] Run new synthetic high-, medium-, and low-risk inputs not in the fixed benchmark; review literal evidence and verification abstention.
- [ ] Verify candidate judge login privately and prepare the updated demo video and presentation links.
- [ ] Approve submission change after the acceptance checks; leave main and previous submission untouched until then.
