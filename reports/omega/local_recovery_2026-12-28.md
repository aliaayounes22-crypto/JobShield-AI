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
