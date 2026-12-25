# Experimental consistency candidate (not deployed)

The frozen model produced different indicator sets on repeated exploratory messages while the high risk label remained stable. This branch tests a full per-category checklist with mandatory keys, one Gemini request per assessment, unchanged sampling defaults and the frozen validator. Category decisions are serialized in canonical order; exact semantic repeatability is not guaranteed. No historical holdout messages or results are used for this experiment.

On a free-tier Gemini project with billing disabled, run `python consistency_experiment.py` (five repeated runs of a new multi-indicator synthetic development message per variant, ten calls total plus bounded retries). Run `python consistency_experiment.py --case CS02 --repeats 3` and `python consistency_experiment.py --case CS03 --repeats 3` for low/medium development checks. The same command resumes after interruptions. Actual accuracy and agreement must be evaluated separately; no candidate performance claim until runs complete. The current production version remains unchanged. A successful candidate needs a fresh independent holdout before replacing it.

Unit tests: `python -m unittest discover -v`. Offline tests use mocks only.
