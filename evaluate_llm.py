"""Live Gemini evaluation. Only dev by default; failed calls cannot count as passes."""
import argparse
import csv
import json
from pathlib import Path
import sys
import time
from llm_agent import analyze_job_llm, read_key, AgentError, MODEL

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--dataset", default=str(Path(__file__).parent / "data" / "dev.csv"))
    p.add_argument("--split", choices=["dev","holdout"], default="dev")
    p.add_argument("--model", default=MODEL)
    p.add_argument("--case", help="Optional case ID within selected split, for targeted development retests")
    p.add_argument("--output", default="llm_dev_results.json")
    args = p.parse_args()
    with open(args.dataset, encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["split"] == args.split]
    if args.case:
        rows = [r for r in rows if r["id"] == args.case]
    if not rows:
        sys.exit("No cases in selected split.")
    try:
        key = read_key()
    except AgentError as exc:
        sys.exit(str(exc))
    results = []
    for row in rows:
        try:
            r = analyze_job_llm(row["message"], key, args.model)
            got = {i["category"] for i in r["indicators"]}
            expected = set(row["expected_indicators"].split(";")) - {"none", ""}
            results.append({"id":row["id"], "expected_risk":row["expected_risk"],
                            "predicted_risk":r["risk"], "risk_correct":r["risk"]==row["expected_risk"],
                            "indicator_set_correct":got==expected,
                            "expected_indicators":sorted(expected), "output":r})
            print(f'{row["id"]}: expected={row["expected_risk"]}, predicted={r["risk"]}', flush=True)
        except (AgentError, ValueError) as exc:
            results.append({"id":row["id"], "expected_risk":row["expected_risk"], "error":str(exc)})
            print(f'{row["id"]}: {exc} — stopping; report will be incomplete.', file=sys.stderr)
            break
        time.sleep(5)
    completed = [r for r in results if "output" in r]
    high = sum(r["expected_risk"]=="high" for r in rows)
    report = {"model": args.model, "split": args.split, "case_filter":args.case, "cases":len(rows), "completed":len(completed),
              "complete":len(completed)==len(rows), "risk_correct":sum(r["risk_correct"] for r in completed),
              "high_risk_detected":sum(r["expected_risk"]==r["predicted_risk"]=="high" for r in completed),
              "high_risk_total":high, "indicator_set_correct":sum(r["indicator_set_correct"] for r in completed),
              "valid_evidence_quotes":sum(len(r["output"]["indicators"]) for r in completed),
              "verification_abstentions":sum(r["output"]["verification_status"]=="not_verified" for r in completed),
              "recommendation_quality":"requires manual review", "results":results}
    Path(args.output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k:v for k,v in report.items() if k!="results"}, indent=2))
    if not report["complete"]:
        sys.exit(1)

if __name__ == "__main__":
    main()
