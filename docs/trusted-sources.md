# Trusted Sources & Explainable Risk (presentation layer)

Added after the v0.2.1 model and fixed evaluations were completed. The frozen Gemini prompt, taxonomy, Python validation, datasets, raw results, and aggregate metrics remain unchanged. This change adds an explanation of the existing maximum-severity decision rule and curated references to official public guidance. The UI includes reference links in the copied JSON report; the backend response is unchanged.

The source catalog is maintained in `web/app.js`. It contains guidance from the International Labour Organization (fair recruitment fees) and the U.S. Federal Trade Commission (job scams, credentials, phishing, task scams, and malware). References describe general safety patterns rather than verifying the employer or establishing that a specific message is fraudulent. No browsing, search API, additional LLM calls, or external verification is performed. The model cannot invent links. Links open with no referrer and no opener.

The additional live demonstration identified a high-risk upfront fee but did not explicitly flag the demand for card details or a time deadline. The frozen indicator taxonomy does not separately cover all types of personal information or time pressure. This limitation is retained rather than changing the classifier using post-evaluation examples. A later model version would need new development examples and an independent holdout.

Local presentation tests and existing Python unit tests must pass before publishing; hosted UI checks are tracked separately from benchmark results.
