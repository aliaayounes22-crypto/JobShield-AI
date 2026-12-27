# Future AGI hosted verification — JobShield AI v0.2.1

**Author:** Aliaa Ehab Mohamed Younes (Team Alyra)  
**Verified:** 27 December 2026

## 1. Observe: live development trace

The owner installed the Future AGI SDK, supplied API credentials privately and ran:

```bash
python futureagi_jobshield.py trace --case JS01
```

A recorded trace appeared in the Future AGI Observe project `JobShield-AI` at 11:23:13 (GMT+2), status **OK**. JS01 is a synthetic development recruitment message requesting an upfront interview payment. The live Gemini inference and local rubric evaluation returned the expected high risk and upfront-fee indicator, with literal evidence and employer verification abstention.

Recorded trace structure:

- JobShield analyze recruitment message (39.5 s)
  - Gemini indicator extraction (2.1 s)
  - Validate exact evidence and calculate risk (7 ms)
  - Future AGI local rubric evaluation (35.8 s)

These timings are observations from one trace, not a latency benchmark. Token/cost telemetry is not validated. Evaluation inside this trace was local Agent Learning Kit scoring exported as a span, not a hosted LLM judge. The hosted trace was verified in the dashboard; the production Vercel endpoint is not claimed to export every user's request to Future AGI.

![Observed JS01 trace, status OK](evidence/futureagi-trace-status.webp)

## 2. Evaluate: fixed holdout predictions

Uploaded the 12 development cases and 8 held-out cases as separate datasets, then uploaded [saved holdout predictions](evidence/JobShield_Holdout_Predictions.csv) to a separate dataset named `JobShield-Holdout-Evaluation`. The original frozen data, model and reports were not changed.

All four custom Python code evaluations ran in the Future AGI dataset workspace on the same eight saved prediction rows (JS13–JS20). They compare the reference labels against the baseline or the frozen JobShield agent outputs, without calling Gemini again or using an LLM judge.

| Hosted code evaluation | Baseline v0.1 | JobShield v0.2.1 |
|---|---:|---:|
| Risk-label exact match | 2/8 (25%) | 8/8 (100%) |
| Indicator-set exact match | 2/8 (25%) | 8/8 (100%) |

Both metrics improved by 75 percentage points on this fixed synthetic holdout. These outcomes match the previously saved ALK metric results. The hosted summary is shown below.

![Future AGI dataset Summary: all four code evaluation results](evidence/futureagi-holdout-summary.webp)

The Summary's automated critical-issues panel was unavailable because it requires at least 15 rows. The holdout was intentionally kept at eight rows; no examples were added or relabeled to produce a more favorable score.

### Reproduce the hosted evaluation

Import the linked CSV to a new Future AGI dataset. Create four Single, Python Code, Pass/fail evaluators using the following mapping:

| Evaluator name | input | output | expected |
|---|---|---|---|
| jobshield_exact_match | message | jobshield_risk | expected_risk |
| baseline_exact_match | message | baseline_risk | expected_risk |
| jobshield_indicators_match | message | jobshield_indicators | expected_indicators |
| baseline_indicators_match | message | baseline_indicators | expected_indicators |

Risk-label code (same for both risk evaluators):

```python
def evaluate(input, output, expected, context=None, **kwargs):
    match = output == expected
    return {
        "score": 1.0 if match else 0.0,
        "reason": "Exact match" if match else "Mismatch"
    }
```

Indicator-set code (same for both indicator evaluators). The JSON parsing accommodates the platform passing CSV arrays as JSON strings; comparison is independent of ordering.

```python
import json

def evaluate(input, output, expected, context=None, **kwargs):
    try:
        if isinstance(output, str):
            output = json.loads(output)
        if isinstance(expected, str):
            expected = json.loads(expected)
        match = (
            isinstance(output, list)
            and isinstance(expected, list)
            and set(output) == set(expected)
        )
        return {
            "score": 1.0 if match else 0.0,
            "reason": f"Expected: {expected} | Actual: {output}"
        }
    except (ValueError, TypeError) as e:
        return {
            "score": 0.0,
            "reason": f"Invalid format: {e}"
        }
```

Run each evaluator on all eight rows and inspect the Summary. Test the first row (JS13) to confirm the baseline fails both metrics and JobShield passes both.

## 3. Scope and caveats

- The benchmark uses 20 synthetic messages (12 development, 8 held out), not a representative real-world dataset.
- The held-out results measure risk labels and exact indicator sets, not fraud probability, employer verification, or comprehensive safety.
- The hosted code evals independently compare existing predictions to fixed labels; they do not rerun the agent. The live trace demonstrates a separate fresh development inference.
- No API or secret keys, passwords, trace identifiers, real job seeker data or paid model judge claims are included in this evidence.
- See [evaluation methodology and local results](evaluation.md) for additional metrics, limitations, and the frozen benchmark.

