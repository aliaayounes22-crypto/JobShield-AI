# Model consistency experiment — 26 December 2026

Owner: Aliaa Ehab Mohamed Younes (Team Alyra). The owner executed 22 Gemini calls locally and supplied the three original JSON reports. The reports were checked against the experiment definitions, prompt/schema hashes, exact evidence substrings, valid severity and verification abstention, and recomputed summaries. Original bytes are retained in `reports/consistency/`.

## Motivation and method

An exploratory live demo showed the same high-risk classification but different indicator sets across attempts on a complex recruitment message. We investigated a separate candidate that requires the model to review all ten categories independently in a structured checklist. The same Gemini model (`gemini-3.5-flash-lite`), default sampling settings, and frozen Python validator were retained. The candidate was not deployed.

Three **new synthetic development messages** were used, distinct from the original benchmark. Each version was run five times on CS01 (explicit multiple high/medium indicators), three times on CS02 (legitimate process and protective negations), and three times on CS03 (vague employer and duties). Alternating call order reduced ordering bias. Each assessment used one model request, excluding retry behavior. No historical holdout examples were used for tuning.

| Development case | Runs per variant | Frozen risk / exact indicators | Checklist risk / exact indicators | Frozen pairwise set agreement | Checklist pairwise set agreement |
|---|---:|---:|---:|---:|---:|
| CS01 — high | 5 | 5/5 / 5/5 | 5/5 / 5/5 | 10/10 | 10/10 |
| CS02 — low | 3 | 3/3 / 3/3 | 3/3 / 3/3 | 3/3 | 3/3 |
| CS03 — medium | 3 | 3/3 / 3/3 | 3/3 / 3/3 | 3/3 | 3/3 |
| Total | 11 | 11/11 / 11/11 | 11/11 / 11/11 | 16/16 | 16/16 |

Both versions also matched risk labels on all 16 within-case pairs, produced 26/26 literal evidence quotations, and abstained from employer verification on all 11 runs each.

## Decision and limitations

No measurable improvement was established on these three development messages. The frozen v0.2.1 production classifier remains in service; the candidate is retained as an experiment on branch `experiment/consistency-checklist`. This is a controlled tie, not a failed test and not evidence of universal determinism. In particular, repeated runs are correlated and cannot be treated as eleven independent job offers. The original ambiguous demo was not included, so its observed indicator variability remains unresolved. Literal quotation matching is not equivalent to verifying semantic interpretation or employer legitimacy. Any future model revision requires an appropriate independent holdout before promotion.

The historical v0.2.1 development and holdout scores remain unchanged. Do not combine these development trials with the original benchmark or claim a new holdout score.

## Evidence

- [CS01 raw report](../reports/consistency/consistency_CS01_5.json)
- [CS02 raw report](../reports/consistency/consistency_CS02_3.json)
- [CS03 raw report](../reports/consistency/consistency_CS03_3.json)
