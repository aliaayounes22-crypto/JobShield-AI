"""JobShield v0.2.1: resume interrupted development evaluations safely.

Place this file beside llm_agent.py and run it in that folder.
Reuses completed cases from existing evaluation, never silently counts failures.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import sys
import time
from llm_agent import AgentError, MODEL, analyze_job_llm, read_key
from agent import validate_result

ROOT = Path(__file__).resolve().parent
DEFAULT_SOURCE = ROOT / "llm_dev_results_v021_retry.json"
DEFAULT_OUTPUT = ROOT / "llm_dev_results_v021_resumed.json"

def load_rows(path):
    raw = Path(path).read_bytes()
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["split"] == "dev"]
    if not rows or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Missing or duplicate development case IDs.")
    return rows, hashlib.sha256(raw).hexdigest()

def result_row(row, result):
    validate_result(row["message"], result)
    got = {x["category"] for x in result["indicators"]}
    exp = set(row["expected_indicators"].split(";")) - {"none", ""}
    return {"id": row["id"], "expected_risk": row["expected_risk"],
            "predicted_risk": result["risk"], "risk_correct": result["risk"] == row["expected_risk"],
            "indicator_set_correct": exp == got, "expected_indicators": sorted(exp),
            "output": result}

def import_completed(report, rows, dataset_hash):
    if report.get("model") != MODEL or report.get("split") != "dev" or report.get("case_filter") is not None:
        raise ValueError("Checkpoint must be from full v0.2.1 dev evaluation with the same model.")
    if report.get("cases") != len(rows):
        raise ValueError("Case count differs from current dev dataset.")
    if report.get("dataset_sha256") not in (None, dataset_hash):
        raise ValueError("Dataset differs from existing checkpoint.")
    lookup = {r["id"]: r for r in rows}
    completed = {}
    for old in report.get("results", []):
        if old["id"] not in lookup:
            raise ValueError("Checkpoint includes a case outside the dev dataset.")
        if "output" not in old:
            continue
        if old["id"] in completed or old["expected_risk"] != lookup[old["id"]]["expected_risk"]:
            raise ValueError("Invalid or duplicate checkpoint case.")
        completed[old["id"]] = result_row(lookup[old["id"]], old["output"])
    return completed

def retryable(exc):
    text = str(exc)
    return any(f"HTTP {code}." in text for code in (429, 500, 502, 503, 504)) or "Network/timeout" in text

def analyze_with_retry(message, key, sleeps=(10,25,50), analyzer=analyze_job_llm, sleeper=time.sleep):
    for i in range(len(sleeps) + 1):
        try:
            return analyzer(message, key, MODEL)
        except AgentError as exc:
            if i == len(sleeps) or not retryable(exc):
                raise
            print(f"Temporary API error. Retry {i+1}/{len(sleeps)} in {sleeps[i]} seconds.", flush=True)
            sleeper(sleeps[i])

def build_report(rows, finished, digest, history, error=None):
    done = [finished[r["id"]] for r in rows if r["id"] in finished]
    results = done + ([error] if error else [])
    return {"model":MODEL, "split":"dev", "case_filter":None, "dataset_sha256":digest,
            "cases":len(rows), "completed":len(done), "complete":len(done)==len(rows),
            "risk_correct":sum(r["risk_correct"] for r in done),
            "high_risk_detected":sum(r["expected_risk"]==r["predicted_risk"]=="high" for r in done),
            "high_risk_total":sum(r["expected_risk"]=="high" for r in rows),
            "indicator_set_correct":sum(r["indicator_set_correct"] for r in done),
            "valid_evidence_quotes":sum(len(r["output"]["indicators"]) for r in done),
            "verification_abstentions":sum(r["output"]["verification_status"]=="not_verified" for r in done),
            "recommendation_quality":"requires manual review",
            "resume_history":history,
            "results":results}

def save_report(path, report):
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--resume-from", type=Path, default=DEFAULT_SOURCE)
    p.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    p.add_argument("--dataset", type=Path, default=ROOT/"data"/"dev.csv")
    args = p.parse_args()
    if args.resume_from.resolve() == args.output.resolve():
        sys.exit("Choose a new output filename to preserve the initial report.")
    source = args.output if args.output.exists() else args.resume_from
    try:
        rows, digest = load_rows(args.dataset)
        old = json.loads(source.read_text(encoding="utf-8-sig"))
        finished = import_completed(old, rows, digest)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        sys.exit(f"Cannot resume: {exc}")
    history = list(old.get("resume_history", []))
    history.append({"source":source.name, "reused_cases":len(finished),
                    "prior_errors":[{"id":r["id"],"error":r["error"]} for r in old.get("results",[]) if "error" in r]})
    print(f"Reusing {len(finished)}/{len(rows)} completed dev cases.", flush=True)
    save_report(args.output, build_report(rows, finished, digest, history))
    pending = [r for r in rows if r["id"] not in finished]
    if pending:
        try:
            key = read_key()
        except AgentError as exc:
            sys.exit(str(exc))
        for row in pending:
            try:
                result = analyze_with_retry(row["message"], key)
                item = result_row(row, result)
                finished[row["id"]] = item
                print(f'{row["id"]}: expected={item["expected_risk"]}, predicted={item["predicted_risk"]}', flush=True)
                save_report(args.output, build_report(rows, finished, digest, history))
                time.sleep(5)
            except (AgentError, ValueError, KeyboardInterrupt) as exc:
                err = {"id":row["id"], "expected_risk":row["expected_risk"],
                       "error":"Interrupted" if isinstance(exc,KeyboardInterrupt) else str(exc)}
                if row["id"] not in finished:
                    save_report(args.output, build_report(rows, finished, digest, history, err))
                print("Stopped safely. Run the same command again to resume.", file=sys.stderr)
                break
    report = json.loads(args.output.read_text(encoding="utf-8"))
    print(json.dumps({k:v for k,v in report.items() if k not in ("results","resume_history")}, indent=2))
    print(f"Saved: {args.output.name}")
    if not report["complete"]:
        sys.exit(1)

if __name__ == "__main__":
    main()
