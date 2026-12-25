"""Evaluate only the explicitly chosen split; default: development."""
import argparse
import csv
import json
from pathlib import Path
from agent import analyze_job

def evaluate(path, split):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["split"] == split]
    if not rows:
        raise ValueError(f"No {split} cases found.")
    results = []
    for row in rows:
        output = analyze_job(row["message"])
        expected = set(row["expected_indicators"].split(";")) - {"none", ""}
        predicted = {i["category"] for i in output["indicators"]}
        results.append({
            "id": row["id"],
            "expected_risk": row["expected_risk"],
            "predicted_risk": output["risk"],
            "risk_correct": output["risk"] == row["expected_risk"],
            "indicator_match": expected == predicted,
            "expected_indicators": sorted(expected),
            "predicted_indicators": sorted(predicted),
            "evidence_valid": all(i["evidence"] and i["evidence"] in row["message"] for i in output["indicators"]),
            "evidence_count": len(output["indicators"]),
            "verification_abstained": output["verification_status"] == "not_verified",
            "reference_action": row["recommended_action"],
            "analysis": output,
        })
    high = [r for r in results if r["expected_risk"] == "high"]
    evidence_total = sum(r["evidence_count"] for r in results)
    # Count actual quotes, not no-flag messages as evidence successes.
    evidence_valid = sum(sum(bool(i["evidence"]) and i["evidence"] in row["message"]
        for i in r["analysis"]["indicators"]) for r,row in zip(results,rows))
    return {
        "split": split, "cases": len(rows),
        "risk_correct": sum(r["risk_correct"] for r in results),
        "high_risk_detected": sum(r["predicted_risk"] == "high" for r in high),
        "high_risk_total": len(high),
        "indicator_set_correct": sum(r["indicator_match"] for r in results),
        "valid_evidence_quotes": evidence_valid,
        "total_evidence_quotes": evidence_total,
        "verification_abstentions": sum(r["verification_abstained"] for r in results),
        "recommendation_quality": "requires manual review",
        "results": results,
    }

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default=str(Path(__file__).parent / "data" / "dev.csv"))
    parser.add_argument("--split", choices=["dev","holdout"], default="dev")
    parser.add_argument("--output", help="Optional JSON report path")
    args = parser.parse_args()
    report = evaluate(args.dataset, args.split)
    print(json.dumps({k:v for k,v in report.items() if k != "results"}, ensure_ascii=False, indent=2))
    for r in report["results"]:
        print(f'{r["id"]}: expected={r["expected_risk"]}, predicted={r["predicted_risk"]}, indicators={"OK" if r["indicator_match"] else "CHECK"}')
    if args.output:
        Path(args.output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
