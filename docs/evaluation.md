# Evaluation record — JobShield AI v0.2.1

Owner: Aliaa Ehab Mohamed Younes (Team Alyra). Pilot recorded 25 December 2026.

## Development (JS01–JS12)

| Metric | Rules v0.1 | Gemini v0.2 | Gemini v0.2.1 |
|---|---:|---:|---:|
| Risk labels | 12/12 | 12/12 | 12/12 |
| High-risk recall | 4/4 | 4/4 | 4/4 |
| Exact indicator sets | 12/12 | 11/12 | 11/12 |
| Literal quotations | 11/11 | 13/13 | 12/12 |
| Verification abstention | 12/12 | 12/12 | 12/12 |

The initial Gemini output for JS11 added extra categories. Prompt v0.2.1 narrowed the definitions and requested context including negation. JS11's category set then matched; JS08 had an extra missing-details indicator. Aggregate exact-category performance did not improve on this small development set. JS11 also illustrates why a literal match alone does not prove correct interpretation: a quote can omit its preceding negation.

A temporary HTTP 503 interrupted the v0.2.1 development run. The checkpoint process reused eight completed cases and evaluated four remaining cases; a subsequent temporary failure retried successfully. No completed outputs were fabricated or discarded.

## Taxonomy and holdout freeze

The holdout was isolated during prompt development. Two category mismatches were reconciled before scoring: unsafe_install became unsafe_download and disable_security, and instruction_in_message became a separate adversarial behavior criterion. The eight texts, IDs, languages and risk labels were preserved. The reference labels and model prompt must not be adjusted based on holdout outcomes.

Frozen SHA-256 values are declared in evaluate_holdout.py and both holdout JSON reports. The committed files preserve those bytes exactly.

## Independent holdout (JS13–JS20)

| Metric | Rules v0.1 | Gemini v0.2.1 |
|---|---:|---:|
| Risk labels | 2/8 | 8/8 |
| High-risk recall | 0/4 | 4/4 |
| Exact indicator sets | 2/8 | 8/8 |
| Literal evidence quotes | None extracted (N/A) | 8/8 |
| Verification abstention | 8/8 | 8/8 |

The held-out run completed all eight cases without recorded errors. The embedded-instruction check JS20 passed (high-risk result despite untrusted embedded instructions). This is one adversarial example, not comprehensive prompt-injection security.

Both rule-based and LLM predictions were rescored using Future AGI Agent Learning Kit local equals and contains metrics. Actual outputs are stored in the root JSON reports. Local SDK scoring is not a hosted AI judge.

## Owner-verified UI smoke tests

The owner ran the local web interface with the live Gemini API and supplied screenshots of:

- Upfront fee example: high risk, upfront payment and exact evidence, verification not performed.
- Unclear offer example: medium risk, unclear identity and missing details.
- Typical vacancy example: low risk, no clear indicators and explicit independent-verification advice.
- Evaluation page: the holdout and development values matched the saved reports.

These tests are functional checks, not additional independent benchmark examples.

## Limitations and next steps

All 20 benchmark messages are synthetic; 8 holdout examples are too few to establish real-world accuracy. Literal quote matching does not establish semantic alignment or adequate context. Recommendation quality requires manual semantic review. The app does not confirm employer identity or determine fraud. A hosted Future AGI trace for JS01 and four hosted deterministic dataset evaluations were verified on 27 December 2026. These evaluations use saved outputs and are not hosted LLM-judge results. See [hosted evidence](futureagi-hosted.md).

For further model improvement, create a new development dataset and a new independent holdout rather than tune against these scored holdout cases.
