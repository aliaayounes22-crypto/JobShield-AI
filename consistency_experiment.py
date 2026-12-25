"""Experimental checklist candidate, never used by the deployed v0.2.1 agent.

Run on a Gemini free-tier project only. Synthetic text is sent to Gemini.
Preserves every completed response in a separate checkpoint; no holdout access.
"""
import argparse
import hashlib
from itertools import combinations
import json
from pathlib import Path
import time

from agent import RULES
from llm_agent import (
    MODEL, SYSTEM, AgentError, Request, urlopen, HTTPError, URLError,
    validate_message, read_key, build_report, analyze_job_llm,
)

CATEGORIES = tuple(RULES)
CANDIDATE_SYSTEM = SYSTEM + """
Additional exhaustive-checklist output contract (replaces the array output format above):
Review EVERY one of the ten categories independently, even if a high-severity
indicator has already been found. Do not stop once you find a fee or other
severe risk. Do not use the overall risk as evidence for another category.
Return one JSON object with all ten category names as keys. Each value is
either an EXACT contiguous quotation supporting that category, or the empty
string if it is absent, uncertain, negated, or insufficiently supported.
Evaluate the entire message for each key. The quote must include wording that
actually shows the request or warning sign, not merely words related to it.
For example "No interview is required" supports no_interview, but ordinary
interview scheduling or an unexplained neutral phrase does not. A normal
salary amount alone is not enough to establish unrealistic_pay. Statements
where an employer pays a candidate, or says never to share an OTP or pay fees,
are protective, not risk requests.
The JSON schema defines the complete checklist. Never omit a key or add keys.
"""
CHECKLIST_SCHEMA = {
    "type": "object",
    "properties": {category: {"type": "string"} for category in CATEGORIES},
    "required": list(CATEGORIES),
    "additionalProperties": False,
}

# New development cases; not the historical holdout. Labels chosen before live comparison.
CASES = {
    "CS01": {
        "message": "We will hire you immediately with no interview required. You must pay a registration fee of 450 EGP before starting the job. Send us your bank password and one-time verification code to activate payroll. We will not disclose the employer name.",
        "expected": ["upfront_fee", "credential_request", "no_interview", "missing_employer"],
        "risk": "high",
    },
    "CS02": {
        "message": "Junior inventory assistant, 20 hours weekly. Apply with your CV through our careers page and attend an interview. We pay candidates for the trial shift. We never ask you to pay a recruitment fee or share a verification code.",
        "expected": [],
        "risk": "low",
    },
    "CS03": {
        "message": "Part-time admin vacancy. The employer name will not be disclosed until later. Details of the job duties are available only on request.",
        "expected": ["missing_employer", "missing_details"],
        "risk": "medium",
    },
}

def request_checklist(message, key, model=MODEL):
    validate_message(message)
    if model != MODEL:
        raise AgentError("The experiment compares the same frozen model only.")
    payload = {
        "systemInstruction": {"parts": [{"text": CANDIDATE_SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps({"recruitment_message": message}, ensure_ascii=False)}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": CHECKLIST_SCHEMA,
            "maxOutputTokens": 3000,
        },
    }
    req = Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
        method="POST",
    )
    try:
        with urlopen(req, timeout=60) as response:
            body = json.loads(response.read())
        candidate = body["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            raise AgentError("Gemini did not finish the response.")
        content = "".join(p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought", False))
        return json.loads(content)
    except HTTPError as exc:
        raise AgentError(f"Gemini API HTTP {exc.code}.") from None
    except (URLError, TimeoutError):
        raise AgentError("Temporary network/timeout connecting to Gemini.") from None
    except (ValueError, UnicodeError, TypeError, IndexError, KeyError):
        raise AgentError("Invalid Gemini JSON; no assessment returned.") from None

def checklist_report(message, checklist):
    if not isinstance(checklist, dict) or set(checklist) != set(CATEGORIES):
        raise AgentError("Incomplete or invalid checklist; no assessment returned.")
    if any(not isinstance(checklist[c], str) for c in CATEGORIES):
        raise AgentError("Checklist values must be strings.")
    # Stable category order regardless of JSON key order. Frozen validator remains authoritative.
    detection = {"indicators": [{"category": c, "evidence": checklist[c]}
                                for c in CATEGORIES if checklist[c] != ""]}
    return build_report(message, detection)

def analyze_candidate(message, key, model=MODEL):
    return checklist_report(message, request_checklist(message, key, model))

def candidates(report):
    return frozenset(i["category"] for i in report["indicators"])

def summary(rows, chosen, repeats):
    result = {}
    for variant in ("frozen", "checklist"):
        data = [row for row in rows if row["variant"] == variant]
        pairs = []
        details = {}
        for case_id in chosen:
            group = [r["report"] for r in data if r["case"] == case_id]
            current = list(combinations(group, 2))
            pairs.extend(current)
            details[case_id] = {"completed": len(group), "expected_runs": repeats,
                "risk_labels": [x["risk"] for x in group],
                "indicator_sets": [sorted(candidates(x)) for x in group]}
        result[variant] = {
            "completed": len(data),
            "planned": repeats * len(chosen),
            "risk_correct": sum(r["report"]["risk"] == CASES[r["case"]]["risk"] for r in data),
            "exact_indicator_runs": sum(candidates(r["report"]) == set(CASES[r["case"]]["expected"]) for r in data),
            "risk_agreement_pairs": sum(a["risk"] == b["risk"] for a,b in pairs),
            "indicator_agreement_pairs": sum(candidates(a) == candidates(b) for a,b in pairs),
            "total_pairs": len(pairs),
            "cases": details,
        }
    return result

def save(path, state):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", choices=["all", *CASES], default="CS01")
    parser.add_argument("--repeats", type=int, choices=range(2, 6), default=5)
    parser.add_argument("--output", default=None)
    parser.add_argument("--delay", type=int, choices=range(3, 31), default=5)
    args = parser.parse_args()
    chosen = list(CASES) if args.case == "all" else [args.case]
    path = Path(args.output or f"consistency_{args.case}_{args.repeats}.json")
    definition = {"model": MODEL, "cases": {i: CASES[i] for i in chosen}, "repeats": args.repeats,
                  "frozen_prompt_sha256": hashlib.sha256(SYSTEM.encode()).hexdigest(),
                  "candidate_prompt_sha256": hashlib.sha256(CANDIDATE_SYSTEM.encode()).hexdigest(),
                  "candidate_schema_sha256": hashlib.sha256(json.dumps(CHECKLIST_SCHEMA, sort_keys=True).encode()).hexdigest()}
    state = {"definition": definition, "rows": [], "complete": False}
    if path.exists():
        state = json.loads(path.read_text(encoding="utf-8"))
        if state["definition"] != definition:
            raise SystemExit("Checkpoint does not match this experiment. Pick a new --output file.")
    planned = len(chosen)*args.repeats*2
    done = {(r["case"], r["trial"], r["variant"]) for r in state["rows"]}
    print(f"Planned {planned} model calls (+ at most 2 retries per temporary failure); reusing {len(done)} completed runs.")
    if planned > 20:
        print("This larger run uses more quota; prefer a single case first.")
    if len(done) == planned:
        state["complete"] = True
        state["summary"] = summary(state["rows"], chosen, args.repeats)
        save(path,state)
        print(json.dumps(state["summary"], indent=2))
        return
    print("Use a free-tier Gemini project with billing disabled. Do not enable billing. Synthetic messages only.")
    key = read_key()
    try:
        for case_id in chosen:
            for trial in range(1,args.repeats+1):
                # Alternate order to reduce order/time effects.
                variants = ("frozen","checklist") if trial % 2 else ("checklist","frozen")
                for variant in variants:
                    if (case_id,trial,variant) in done:
                        continue
                    analyzer = analyze_job_llm if variant == "frozen" else analyze_candidate
                    for attempt in range(3):
                        try:
                            report = analyzer(CASES[case_id]["message"],key,MODEL)
                            break
                        except AgentError as exc:
                            if attempt < 2 and ("HTTP 503" in str(exc) or "timeout" in str(exc).lower()):
                                print(f"Temporary failure. Retry {attempt+1}/2 in 10 seconds.", flush=True)
                                time.sleep(10)
                            else:
                                raise
                    state["rows"].append({"case":case_id,"trial":trial,"variant":variant,"report":report})
                    done.add((case_id,trial,variant))
                    state["summary"] = summary(state["rows"],chosen,args.repeats)
                    save(path,state)
                    print(f"{case_id} {variant} run {trial}: {report['risk']}; {', '.join(sorted(candidates(report))) or '(none)'}", flush=True)
                    time.sleep(args.delay)
    except (AgentError, KeyboardInterrupt) as exc:
        state["complete"] = False
        state["summary"] = summary(state["rows"],chosen,args.repeats)
        save(path,state)
        print(f"Stopped: {exc or 'interrupted'}. Completed {len(done)}/{planned}; rerun the same command to resume.")
        print(json.dumps(state["summary"], indent=2))
        raise SystemExit(1)
    state["complete"] = len(done)==planned
    state["summary"] = summary(state["rows"],chosen,args.repeats)
    save(path,state)
    print(json.dumps(state["summary"],indent=2))
    print("Saved:", path)
    print("Development-only experiment. Review accuracy and agreement together; no new holdout claim.")

if __name__ == "__main__":
    main()
