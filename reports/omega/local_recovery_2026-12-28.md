# JobShield Omega candidate — local recovery evidence

Date: 28 December 2026. Baseline commit: `a2d1a03a32598d7005dc2abfbb6f18faac97505a`.  
Omega: official `@future-agi/omega-core@1.7.0`, Node 24.24.0, Python 3.12.16, SQLite on local disk.

## Result of executed tests

| Test suite | Observed result |
|---|---:|
| Original Python unittest suite | 33 / 33 passed |
| Original trusted sources JavaScript suite | Passed |
| New Omega automated test suite | 10 / 10 passed |
| Saved report replay (within the Omega suite) | 12/12 dev and 8/8 holdout exact full-report equivalence |

The original 48 GitHub files were reconstructed and verified against the source Git blob SHAs before work. Existing classifier and evaluation data remain byte-identical. The only existing files changed are README and .gitignore. The test suite is under `omega/tests`.

A child process reached the actual Omega `validate_and_report` node, with the native extraction checkpoint already committed, then was terminated by SIGKILL. A distinct process resumed using the saved native checkpoint. Test extraction was provided by an injected fixture, not Gemini. The resumed process would throw if asked to repeat extraction. The observed test log was:

```text
SIGKILL verified: {"saved":["input","validate_input","extract_indicators"],"next":["validate_and_report"],"before":1,"after":1,"status":"completed","risk":"high"}
```

The same suite tested native drain, an interruption after the final checkpoint but before result commit, Arabic evidence preservation, exact input/claim checks, one temporary-error retry, a permanent provider error, fabricated evidence rejection and HTTP pause/resume/delete endpoints.

## Reproduction

```sh
npm ci --prefix omega
npm test --prefix omega
python -m unittest -v
node --test test_trusted_sources.js
```

The process kill, checkpoint persistence, Omega replay and Python evidence validation are real. Provider calls in the automated recovery tests are clearly labeled fixtures; the regression replays existing extraction fields. The count above is extraction attempts, not measured token use or provider-billed requests. No new live Gemini inference was made and the eight-case original evaluation is not a real-world accuracy guarantee. The local browser automation attempt could not launch the installed Chromium executable; the HTTP interface and script syntax were tested but visual browser review remains pending. The public Vercel demo and competition submission have not been changed.

Next gate: privately configure the Gemini key and repeat the same pause/restart/resume sequence on a new redacted message, then prove the isolated hosted version using persistent storage before any production merge.

## Follow-up local live verification and encoding fix (29 December 2026)

The owner demonstrated a live Gemini pause/resume on an unseen synthetic English offer requesting a 450 EGP recruitment fee: one extraction attempt, checkpoint 2 paused, checkpoint 4 completed, same job ID, high risk with the matching evidence and verification abstention. This was a direct pause/resume, not a confirmed server restart.

A later Arabic live run was rejected at the evidence/report step: both detected categories were plausible but neither extracted quotation exactly matched the original text. The original guardrail correctly failed closed. A compatibility test independently reproduced an Arabic workflow failure with Python stdio forced to cp1252. The bridge now explicitly reads and writes UTF-8 bytes; the forced cp1252 Arabic workflow test and new direct cp1252/cp1256 transport test passed locally. This does not establish that the code page was the sole cause of the owner's rejected extraction; a fresh live Arabic run and server restart are still needed. No original classifier code, prompt, dataset or saved benchmark was changed.

Full Omega test suite after the UTF-8 fix: **11/11 passed**, including all 20 replayed reports.

## Confirmed live local recovery after server restart (29 December 2026)

The owner ran a fresh synthetic Arabic recruitment message on Windows using the actual Gemini API, with `PYTHONIOENCODING=utf-8` and `PYTHONUTF8=1` in the local terminal (the older downloaded copy). The owner confirmed pressing Ctrl+C to stop the local server, relaunching it, entering the API key privately again, refreshing the page and pressing Resume. The screenshots before and after show the same application job ID and the following values:

| Observed UI field | Before restart | After resume |
|---|---|---|
| Status | Paused | Completed |
| Omega checkpoint | 2 | 4 |
| Extraction attempts | 1 | 1 |
| Validation and final report steps | Pending | Complete |

This confirms real-provider recovery across a clean local server restart at a persisted checkpoint. The screenshots verify progress, job identity and the application-level extraction attempt count; the full Arabic risk report was not yet inspected separately. The API key was not shared or captured. This is distinct from the automated SIGKILL tests using provider fixtures; it is not a hosted recovery or proof of no repeat provider calls after a crash *during* an uncommitted request. The permanent UTF-8 bridge fix is covered by 11/11 automated Omega tests; the owner used the environment workaround for this successful live run.

Next gate: validate a separate hosted candidate with genuinely persistent storage, authentication and retention protections. No production deployment or project submission has been changed.
