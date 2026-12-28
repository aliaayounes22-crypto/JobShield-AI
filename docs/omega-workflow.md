# JobShield AI — Omega durable execution (Track 1 experimental branch)

**Status:** Candidate implementation; local live Gemini checkpoint recovery confirmed after a server restart. Original v0.2.1 production deployment and submission are unchanged.  
**Author:** Aliaa Ehab Mohamed Younes (Team Alyra)

## Requirements and approach

The Track 1 draft asks judges to supply an unseen task, interrupt the agent, and see it finish. This implementation uses the official, version-pinned `@future-agi/omega-core@1.7.0` rather than replacing Gemini or simulating the runner.

- [Omega workflow execution](https://docs.futureagi.com/docs/omega/concepts/workflow-execution/)
- [Omega crash-safe workflow example](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/)
- [Omega installation](https://docs.futureagi.com/docs/omega/get-started/installation)

```text
Recruitment message (untrusted text)
    -> Omega validate_input -> durable checkpoint
    -> Omega extract_indicators -> durable checkpoint
    -> Omega validate_and_report -> durable checkpoint
    -> Omega final -> completed report
```

`omega/workflow.mjs` constructs an actual `AgentWorkflowRunner` and registered tools. The Python bridge calls the existing `validate_message`, `request_indicators`, and `build_report` functions; the frozen Gemini prompt, taxonomy, literal evidence guardrails, risk logic, verification abstention, guidance and original evaluation assets are unchanged. The renderer and curated references are reused from the original web application.

The runner's awaited `workflow.checkpointed` hook commits the complete native checkpoint into SQLite (WAL, FULL synchronous); an official Omega file journal is also scoped to a stable application job ID. `runner.resume(workflow, input, {checkpoint})` restores the graph, not a manually manufactured output. The application ID is constant; Omega can generate a new execution ID per invocation. A successful checkpoint prevents re-execution of its completed steps. A running worker can be killed; its durable claim is recoverable once the process has exited. A duplicate active claim is rejected on the same host. The file journal and checkpoint are stored outside the tracked code. No employer checks or external actions are added.

A pause uses Omega's native drain signal: it finishes the current superstep, then waits. The check box in the local interface requests a deterministic **boundary** immediately after extraction, but the content/result always comes from live Gemini and the frozen Python validator. A separate Interrupt Worker button sends SIGKILL to the worker process owned by the local web server. If a worker dies before the provider result is committed, a request can be repeated (and may consume quota). Neither ordinary pause nor SIGKILL is a promise to cancel a provider-side request already in flight. The checkpoint does not contain the Gemini key. Transient API errors are retried at most twice; permanent errors or ungrounded evidence produce no report.

## Run locally with the real Gemini API

Requirements: Python 3.12 or later supported by the original repo, Node.js >=22.18, a private Gemini API key and network access. The original app still starts with `python app.py` and does not require Omega.

From the repo root on this experimental branch:

```sh
npm ci --prefix omega
python omega/launch_local.py
```

The launcher prompts privately for the Gemini API key if it is not already set, passes it only to the local child environment, and starts the **loopback-only** demo at http://127.0.0.1:8766. Keep the terminal open. No key is stored in files or sent to the browser. Do not expose the local server publicly.

1. Paste a fresh synthetic or fully redacted recruitment message. The content must not contain real credentials, names, contact details, or other personal data.
2. Keep **Pause after extraction** checked and click **Start durable analysis**.
3. Wait for **paused**. The extraction checkpoint and attempt count are saved; no partial risk assessment is rendered.
4. Refresh the page (same browser) or stop/restart the local server after the worker has exited. The saved job ID is remembered locally. Click **Resume**.
5. The workflow should complete, showing the same Job ID, no additional extraction attempt after its committed step, and the usual risk report, exact evidence, sources and recommended actions.
6. To test harder interruption, uncheck automatic pause and click **Interrupt worker** while a job is running; once the worker exits, Resume uses the latest checkpoint. If it was interrupted before extraction was committed, that extraction may be retried.
7. Delete the saved job from the UI when finished. Keep the original live demo link as-is until the hosted Omega candidate is independently proven.

For CLI reproducibility, set the key privately in your terminal (not as a published command). The CLI reads the message from stdin:

```sh
node omega/cli.mjs start --pause-after-extraction < redacted_message.txt
node omega/cli.mjs status JOB_ID
node omega/cli.mjs resume JOB_ID
node omega/cli.mjs delete JOB_ID
```

In the CLI and UI the attempt count records extraction bridge attempts, not provider-billed requests. A transient provider retry can increase the count.

## Tests and scope

```sh
python -m unittest -v
node --test test_trusted_sources.js
npm ci --prefix omega
npm test --prefix omega
```

Automated tests use the **real Omega runner, real persistence, real OS process interruption, and real Python validation/report code**. Only provider extraction is injected with clearly identified synthetic or previously recorded results; the live UI and CLI contain no test selector and use the real Gemini provider. This does not prove live provider availability, accuracy on unseen messages, or deployment readiness.

- Native drain + resume; fresh versus resumed report equivalence; repeat resume does not re-run a completed job.
- SIGKILL after the committed extraction, then restart a distinct OS process: one extraction attempt before, one after, completed report.
- Recovery after a finished Omega checkpoint but before application result commit.
- Arabic evidence, temporary provider retry, permanent provider failure, fabricated quote rejection, duplicate claim and deletion.
- HTTP endpoint pause, refresh/status, resume and deletion.
- Frozen hash verification; replay **12 development and 8 held-out saved extractions** through the wrapped Python validator and compare the complete reports. No holdout tuning and no fresh Gemini inference.

Original fixed holdout results (8 synthetic messages): risk accuracy and exact indicator sets 8/8 for JobShield v0.2.1 vs 2/8 for the baseline. These are historical recorded benchmark results, separate from recovery testing. See [evaluation results](evaluation.md) and [hosted evidence](futureagi-hosted.md).

## Privacy and production readiness

Checkpoint state and the per-job journal include the input and model output. The local data directory defaults to `.jobshield-omega/` (override with `JOBSHIELD_OMEGA_DIR`), is private on Unix and excluded from git. Use only synthetic or fully redacted text. The prototype does not automatically expire jobs; delete each job after use. Deletion removes its records/journal, but is not a guarantee of forensic erasure. Do not use shared machines for confidential data.

The original Flask/Vercel endpoints are unchanged. This local single-host candidate is not a public multi-tenant deployment. **Do not use Vercel function memory or a temporary filesystem as the durable store.** A public preview requires a separate persistent backend, access controls and user/job ownership, request limits, retention/deletion, concurrent worker recovery and verified secret handling. No paid hosting has been purchased. The owner-confirmed live local Gemini recovery test passed; see the [recovery evidence](../reports/omega/local_recovery_2026-12-28.md). Do not merge into main or update the current submission until a separate deployment review and owner approval.

## Demo and submission checklist (hosted verification and materials pending)

- Record a new, unseen message, a real extraction, persisted checkpoint, interruption, resume, and final report. Show job ID, checkpoint and attempt count. Do not call synthetic-provider tests a live Gemini result.
- Update presentation with the graph and actual independently observed recovery result, retaining the original benchmark size and limitations.
- Add a clearly labeled recovery report to Future AGI documentation; optionally export a separate synthetic trace, without claiming production tracing.
- Update competition materials only after a working hosted or reproducible local candidate and user approval.

### Windows UTF-8 compatibility

The JSON-over-stdio Python bridge uses explicit UTF-8 bytes for input and output, independent of the Windows system code page. If running an older copy, set `PYTHONIOENCODING=utf-8` and `PYTHONUTF8=1` in the same terminal before launching. Do not bypass exact evidence validation: if a saved extraction contains evidence that is not literally present in the original message, resuming the same checkpoint cannot repair the model output. Record the rejected run, delete it using the local UI if no longer needed, and start a new fully redacted message after correcting the environment.
