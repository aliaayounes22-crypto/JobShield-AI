# JobShield AI

**Know before you apply.** JobShield AI helps job seekers identify suspicious recruitment messages, understand the evidence, and choose safer next steps. Built by **Aliaa Ehab Mohamed Younes (Team Alyra)** for Future AGI Hacks.

## Live Demo (Vercel)

**Omega Track 1 candidate:** [Open the durable Vercel demo](https://jobshield-omega-candidate.vercel.app/) — this branch (`feature/omega-vercel-candidate`).

**Original deployment (unchanged):** [JobShield AI](https://jobshield-ai-liart.vercel.app/) — `main`. The candidate is isolated from the original project and submission.

The hosted demo is access-protected. Sign in as `judge` using the candidate demo password supplied privately with the submission. Use only synthetic or fully redacted inputs. Judge login credentials will be provided privately to the judging committee. Passwords and API keys are not published in this repository. The Gemini API key remains server-side.

## Problem

Recruitment messages can request upfront fees, credentials, unsafe downloads, or personal information. Job seekers need an accessible way to recognize risk indicators without ungrounded accusations against employers.

## MVP

Paste a redacted English or Arabic job advertisement, email, or chat message. Receive a **low / medium / high** risk classification, quoted evidence, explanations, and practical recommendations. Results are not employer verification, and a low-risk result does not make an offer safe.

### How it works

```
Job message (untrusted text)
  -> Gemini: structured indicator categories + exact quotes
  -> Python: schema, category and exact-substring validation
  -> Deterministic severity + category-specific safety advice
  -> Risk report (employer: not verified)
```

The model does not browse links or execute instructions contained in a recruitment message. If the API or validation fails, the app returns an error instead of pretending to have produced a valid result. The frozen baseline and Gemini agent are included for comparison; Future AGI's Agent Learning Kit scores recorded outputs with local equals/contains metrics.

## Run the local app

Recommended: Python 3.12 or later. The local app and CLI use the Python standard library; no web framework installation is needed.

1. Clone or download this repository.
2. Open a terminal in the project folder.
3. Run:

```bash
python app.py
```

Enter your own Gemini API key at the hidden prompt, or set `GEMINI_API_KEY` in your private environment. Open http://127.0.0.1:8765/ if the browser does not open automatically. Keep the terminal running; press Ctrl+C to stop. The API key stays on the server side. Use only synthetic or redacted messages.

Try the three built-in examples, then open **Evaluation** to view the saved benchmark results. The interface is English and supports Arabic/English input and report text. The local version runs on your own computer. The primary hosted demo is deployed on Vercel (see the Live Demo section above). Render remains an optional alternative; see the [Render configuration and guide](docs/deployment.md).

## Evaluation and reliability

The dataset consists of **20 synthetic recruitment messages**: 12 development cases and 8 held-out cases. Only development cases were used to refine the prompt. The holdout taxonomy was normalized before testing, preserving original message and risk labels. The agent was frozen before its holdout run.

| Independent holdout metric | Python baseline v0.1 | Gemini + validation v0.2.1 |
|---|---:|---:|
| Risk label accuracy | 2/8 (25%) | 8/8 (100%) |
| High-risk recall | 0/4 | 4/4 |
| Exact indicator sets | 2/8 | 8/8 |
| Literal evidence quotes | None extracted (N/A) | 8/8 |
| Verification abstention | 8/8 | 8/8 |

**75 percentage-point improvement** in risk classification on this fixed synthetic holdout, compared with the baseline. A separate embedded-instruction test (JS20) also passed. The 12 development examples matched 12/12 risk labels and 11/12 exact indicator sets after prompt refinement.

These are real saved pilot results, not an estimate of accuracy on real job offers. Exact substring checks are necessary but not enough to establish semantic evidence quality. Recommendations require manual semantic review. See [evaluation details](docs/evaluation.md) and the machine-readable reports below.

## Future AGI integration

Install the optional evaluation/tracing SDK:

```bash
python -m pip install -r requirements_futureagi.txt
python futureagi_jobshield.py eval
```

This rescores the saved development reports using Future AGI's local ALK metrics without requesting another Gemini inference or a hosted judge.

```bash
python evaluate_holdout.py
```

This verifies frozen file hashes and reuses the committed holdout checkpoint, then rescores its completed outputs with Future AGI local metrics. If running on a fresh copy without the checkpoint, it will make new Gemini calls and save each completed case. Do not use holdout cases to tune the prompt.

Hosted tracing is implemented for a separate **synthetic development example**:

```bash
python futureagi_jobshield.py trace
```

It requests Future AGI credentials and a Gemini key privately and creates nested agent, extraction, guardrail and evaluator spans. **Hosted trace delivery was confirmed on 27 December 2026** in Future AGI Observe → Tracing → JobShield-AI for synthetic development case JS01 (status OK). Four deterministic code evaluations were also run on the eight held-out saved predictions in Future AGI's dataset workspace. Both risk-label and exact indicator-set matching scored 8/8 (100%) for JobShield and 2/8 (25%) for the Python baseline. These dashboard evaluations rescore recorded predictions; they are not a new inference experiment or an LLM judge. See [hosted evidence and reproduction steps](docs/futureagi-hosted.md).

## Tests

From the candidate branch root, using Node.js >=22.18 and Python 3.12+:

```bash
npm ci --prefix omega
python -m unittest -v
node --test test_trusted_sources.js
npm test --prefix omega
python evaluate.py
```

On 31 December 2026 a fresh verification of the public candidate snapshot (76/76 Git blob hashes matched) installed pinned dependencies and passed **52/52 tests**: 33 Python, 1 trusted-source JavaScript and 18 Omega tests. The 20 frozen saved predictions replayed identically. Automated tests use fixture detections and a Redis REST contract double where needed; they do not constitute a fresh live Gemini accuracy result or independent Docker build.

Unit tests cover the baseline and structured LLM output validation. The owner also verified all three live UI smoke examples (high, medium, low) and the evaluation page. The agent and normalized holdout files are preserved byte-for-byte.

## Repository map

- `app.py`, `web/`: local UI and HTTP server
- `vercel_app.py`, `vercel.json`: primary Vercel deployment
- `hosted_app.py`, `render.yaml`: optional alternative Render deployment
- `agent.py`: deterministic Python baseline and validation
- `llm_agent.py`: frozen Gemini extraction agent
- `data/dev.csv`, `JobShield_Holdout_v02_1.csv`: fixed synthetic datasets
- `evaluate.py`, `evaluate_llm.py`, `resume_evaluation.py`, `evaluate_holdout.py`: evaluation and checkpoint recovery
- `futureagi_jobshield.py`: local ALK evaluation and optional hosted tracing
- `reports/`: baseline and original Gemini dev records; UI aggregates
- `llm_dev_results_v021_resumed.json`, `holdout_results_v021.json`: actual completed run outputs
- `futureagi_dev_evaluation.json`, `futureagi_holdout_evaluation.json`: recorded SDK scores
- `docs/evaluation.md`: methodology, limitations and verification status
- `docs/futureagi-hosted.md` and `docs/evidence/`: hosted evaluation and tracing evidence

## Privacy and limitations

The submitted text is sent to Gemini. Remove names, contact details, account numbers, passwords and sensitive recruitment information before use. Do not commit API keys or credentials. The local app does not intentionally persist user submissions. External employers, links and job listings are not validated. This is an educational risk-assessment prototype, not proof of fraud or professional verification.

## Omega durable execution (Track 1 candidate)

A separate local prototype uses **Future AGI Omega** to checkpoint and resume the same recruitment analysis through the frozen Gemini + Python functions. The original website and benchmark remain unchanged.

To run the candidate locally with your Gemini key (Node.js >=22.18 and Python 3.12+ required):

```sh
npm ci --prefix omega
python omega/launch_local.py
```

Visit http://127.0.0.1:8766 and use the checkpoint, pause, interruption and resume controls. This preview is local-only. The test suite includes actual process-kill/restart recovery with test-provider fixtures, plus replay of the saved benchmark outputs; a live Gemini recovery test on Windows has also completed after a full local server restart (same job ID, one extraction attempt). See [Omega implementation, reproduction and limitations](docs/omega-workflow.md).

### Optional Render candidate (not deployed)

The separate Render Docker + Upstash Redis candidate stores native Omega checkpoints and the activity journal externally. Local launch remains unchanged. See the [deployment and acceptance-test guide](docs/omega-hosted-candidate.md). Do not use a paid plan or require a card.

### Vercel hosted candidate — verified recovery case

The separate Vercel Hobby deployment uses the beta Container Runtime, the official pinned Omega SDK and Upstash Redis REST storage. A request-bound worker saves its journal/checkpoint remotely; Resume restores the same saved job. A provider call interrupted before the extraction is saved can run again.

**Judge demonstration:**
1. Sign in at the [Omega candidate](https://jobshield-omega-candidate.vercel.app/) using the credentials provided privately.
2. Paste a new synthetic message and confirm the redaction checkbox.
3. Enable **Pause after extraction** to pause at checkpoint 2; use **Resume** to continue. Alternatively, enable **Terminate worker after saved extraction (judge test)** to demonstrate a hard interruption and recovery at that saved boundary.
4. Observe the same job ID, the checkpoint progression, the recorded extraction attempt count and the final risk report. Saved jobs expire after 24 hours or can be explicitly deleted.

**Observed hosted verification (29 December 2026):** the project owner's screenshots show a synthetic upfront-payment case interrupted at checkpoint 2 and completed after Resume at checkpoint 4, with the same job ID and one recorded extraction attempt before and after. The report displayed high risk and literal Arabic evidence. The public `/healthz` endpoint returned OK on 31 December. Local tests exercise actual process kill/restart using fixtures; hosted worker PID/signal and container identity were not independently inspected.

**Independent authenticated live acceptance (31 December 2026):**

| Check | Result |
| --- | --- |
| Judge authentication and unauthorized access | Passed: valid private credentials returned HTTP 200; no credentials returned 401. |
| Ordinary pause and resume | Passed: checkpoint 2 → 4, same job ID, one extraction attempt before and after. A fresh authenticated connection using the same session restored the paused state. |
| Forced interruption at saved extraction and Resume | Passed independently: Interrupted at checkpoint 2 → Completed at checkpoint 4, same job, one extraction attempt. |
| Delete and recovery rejection | Passed: delete returned 200; subsequent read and Resume returned 404. |
| New synthetic high, medium and low cases | Passed: all three returned the expected classification with literal supporting evidence where applicable and employer verification `not_verified`. |
| Manual interrupt during active execution | Not yet confirmed live: multiple timed requests returned `No active worker to interrupt` or missed the running window. Local distributed interruption tests passed; the independently verified forced-interruption path is reproducible. |

The authenticated tests directly exercised the HTTPS routes used by the deployed UI; the reload-equivalent check used a fresh HTTP connection with the same isolated session, not a separate browser DOM test. These small smoke tests are not an accuracy benchmark. See [detailed verification and remaining acceptance](docs/omega-vercel-candidate.md).

The original main deployment and current submission remain unchanged. Free-tier usage limits apply.
