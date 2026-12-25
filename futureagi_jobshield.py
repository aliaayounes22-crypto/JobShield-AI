"""Future AGI add-on for JobShield v0.2.1.

Place alongside agent.py and llm_agent.py. No paid judge is called.
eval: runs official ALK local metrics on saved real dev reports.
trace: makes a live Gemini call on a fixed synthetic dev message, exports
nested agent/LLM/guardrail/evaluator spans with the official tracing SDK.
"""
import argparse
import csv
from getpass import getpass
import json
import os
from pathlib import Path
import sys
from agent import RULES, validate_result
from llm_agent import MODEL, request_indicators, build_report, read_key

ROOT = Path(__file__).resolve().parent
DEV = ROOT / "data" / "dev.csv"
DEFAULT_REPORTS = [ROOT/"reports"/"gemini_v02_dev_results.json",
                   ROOT/"llm_dev_results_v021_resumed.json"]

def load_dev(path=DEV):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = [row for row in csv.DictReader(f) if row["split"] == "dev"]
    if not rows or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Expected a nonempty dev dataset with unique IDs.")
    for r in rows:
        unknown = set(r["expected_indicators"].split(";")) - {"none", ""} - set(RULES)
        if unknown:
            raise ValueError("Dev taxonomy mismatch.")
    return rows

def categories_string(items):
    return json.dumps(sorted(items), ensure_ascii=False, separators=(",",":"))

def metric(evaluate, name, **kwargs):
    # Actual Future AGI Agent Learning Kit local evaluation.
    verdict = evaluate(name, **kwargs)
    if verdict.score is None or verdict.passed is None:
        raise RuntimeError("Future AGI metric did not return a complete score.")
    return {"score":float(verdict.score), "passed":bool(verdict.passed),
            "reason":str(verdict.reason)}

def evaluate_output(evaluate, row, output):
    validate_result(row["message"], output)
    expected = set(row["expected_indicators"].split(";")) - {"none", ""}
    predicted = {i["category"] for i in output["indicators"]}
    evidence = []
    for i in output["indicators"]:
        result = metric(evaluate, "contains", output=row["message"], keyword=i["evidence"])
        evidence.append({"category": i["category"], "quote": i["evidence"], "metric":result,
                         "exact_substring": i["evidence"] in row["message"]})
    return {"id":row["id"], "expected_risk":row["expected_risk"], "predicted_risk":output["risk"],
            "risk":metric(evaluate,"equals", output=output["risk"], expected_output=row["expected_risk"]),
            "indicator_set":metric(evaluate,"equals", output=categories_string(predicted), expected_output=categories_string(expected)),
            "evidence":evidence,
            "verification":metric(evaluate,"equals", output=output["verification_status"], expected_output="not_verified")}

def summarize(scored, label):
    high = [r for r in scored if r["expected_risk"]=="high"]
    quotes = [e for r in scored for e in r["evidence"]]
    return {"source":label,"cases":len(scored),
            "risk_correct":sum(r["risk"]["passed"] for r in scored),
            "exact_indicator_sets":sum(r["indicator_set"]["passed"] for r in scored),
            "high_risk_detected":sum(r["predicted_risk"]=="high" for r in high),
            "high_risk_total":len(high),
            "valid_evidence_quotes":sum(e["metric"]["passed"] and e["exact_substring"] for e in quotes),
            "total_evidence_quotes":len(quotes),
            "verification_abstentions":sum(r["verification"]["passed"] for r in scored),
            "recommendation_quality":"manual semantic review required",
            "case_results":scored}

def score_report(path, rows, evaluate):
    report=json.loads(Path(path).read_text(encoding="utf-8-sig"))
    if report.get("split")!="dev" or report.get("case_filter") is not None or not report.get("complete"):
        raise ValueError("Only complete, unfiltered dev reports can be scored here.")
    if report.get("model")!=MODEL:
        raise ValueError("Model mismatch; compare only the fixed Gemini model.")
    by_id={}
    for r in report["results"]:
        if r["id"] in by_id or "output" not in r:
            raise ValueError("Duplicate or failed case in complete report.")
        by_id[r["id"]]=r
    if set(by_id)!={r["id"] for r in rows}:
        raise ValueError("Report IDs must match the fixed dev dataset exactly.")
    scored=[]
    for row in rows:
        record=by_id[row["id"]]
        if record["expected_risk"] != row["expected_risk"]:
            raise ValueError("Reference risk mismatch.")
        scored.append(evaluate_output(evaluate,row,record["output"]))
    return summarize(scored,Path(path).name)

def write_json(path,obj):
    Path(path).write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding="utf-8")

def run_eval(args):
    from fi.alk.evals import evaluate
    rows=load_dev()
    paths=args.reports or DEFAULT_REPORTS
    results=[score_report(path,rows,evaluate) for path in paths]
    output={"engine":"Future AGI Agent Learning Kit local metrics (equals, contains)",
            "split":"dev","results":results}
    write_json(args.output,output)
    for summary in results:
        print(json.dumps({k:v for k,v in summary.items() if k!="case_results"},indent=2))
        print("Indicator mismatches:",[r["id"] for r in summary["case_results"] if not r["indicator_set"]["passed"]])
    print(f"Saved genuine SDK evaluation results to: {args.output}")

def secret(name, prompt):
    value=os.environ.get(name)
    if not value:
        if not sys.stdin.isatty():
            raise RuntimeError("Run in an interactive terminal or set credentials privately.")
        value=getpass(prompt)
    if not value.strip():
        raise RuntimeError(f"{name} is missing.")
    os.environ[name]=value.strip()

def trace_one(row,key,tracer,kind,evaluate,extract=request_indicators):
    message=row["message"]
    with tracer.start_as_current_span("JobShield analyze recruitment message",fi_span_kind=kind.AGENT) as root:
        root.set_input(value=message)
        root.set_attributes({"jobshield.version":"0.2.1","jobshield.case_id":row["id"],"jobshield.split":"dev"})
        with tracer.start_as_current_span("Gemini indicator extraction",fi_span_kind=kind.LLM) as span:
            span.set_input(value=message)
            span.set_attributes({"gen_ai.request.model":MODEL})
            detection=extract(message,key,MODEL)
            span.set_output(value=json.dumps(detection,ensure_ascii=False))
        with tracer.start_as_current_span("Validate exact evidence and calculate risk",fi_span_kind=kind.GUARDRAIL) as span:
            span.set_input(value=json.dumps(detection,ensure_ascii=False))
            report=build_report(message,detection)
            span.set_attributes({"jobshield.risk":report["risk"],"jobshield.verification":report["verification_status"]})
            span.set_output(value=json.dumps(report,ensure_ascii=False))
        with tracer.start_as_current_span("Future AGI local rubric evaluation",fi_span_kind=kind.EVALUATOR) as span:
            scored=evaluate_output(evaluate,row,report)
            span.set_attributes({"jobshield.risk_match":scored["risk"]["passed"],
                                 "jobshield.indicator_match":scored["indicator_set"]["passed"]})
            span.set_output(value=json.dumps(scored,ensure_ascii=False))
        root.set_output(value=json.dumps(report,ensure_ascii=False))
    return report,scored

def run_trace(args):
    from fi_instrumentation import register, FITracer
    from fi_instrumentation.fi_types import ProjectType, FiSpanKindValues
    from fi.alk.evals import evaluate

    # Only select a synthetic development example. No arbitrary personal messages.
    row=next((r for r in load_dev() if r["id"]==args.case),None)
    if row is None:
        raise ValueError("Trace case must belong to dev.")
    print("This trace sends a synthetic dev message and output to Google and Future AGI.")
    secret("FI_API_KEY","Paste Future AGI API key (hidden): ")
    secret("FI_SECRET_KEY","Paste Future AGI secret key (hidden): ")
    key=read_key()
    provider=register(project_type=ProjectType.OBSERVE,project_name="JobShield-AI",
                      batch=False,verbose=False)
    tracer=FITracer(provider.get_tracer("jobshield.demo"))
    try:
        report,scored=trace_one(row,key,tracer,FiSpanKindValues,evaluate)
        write_json(args.output,{"case_id":row["id"],"model":MODEL,"analysis":report,
                                "local_futureagi_evaluation":scored})
        print(json.dumps({"case_id":row["id"],"risk":report["risk"],
                          "local_score":scored["risk"]["score"],"output":str(args.output)},indent=2))
    finally:
        # SDK/OpenTelemetry provider flushes completed spans on shutdown.
        provider.shutdown()
    print("Local trace run completed. Confirm the exported trace in Future AGI > Observe > JobShield-AI.")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="command",required=True)
    e=sub.add_parser("eval",help="Local Future AGI metrics on completed dev reports")
    e.add_argument("--reports",nargs="+",type=Path)
    e.add_argument("--output",type=Path,default=ROOT/"futureagi_dev_evaluation.json")
    t=sub.add_parser("trace",help="Trace one live Gemini run with manual child spans")
    t.add_argument("--case",default="JS01")
    t.add_argument("--output",type=Path,default=ROOT/"futureagi_trace_run.json")
    a=p.parse_args()
    try:
        if a.command=="eval":run_eval(a)
        else:run_trace(a)
    except ImportError:
        sys.exit("Missing Future AGI SDK. Run: python -m pip install -r requirements_futureagi.txt")
    except Exception as exc:
        # Do not print arbitrary SDK errors that could include credentials.
        if isinstance(exc,(FileNotFoundError,ValueError)):
            print(f"Cannot complete: {exc}",file=sys.stderr)
        else:
            print(f"Cannot complete ({type(exc).__name__}). Check credentials, SDK setup, or service availability.",file=sys.stderr)
        sys.exit(1)

if __name__=="__main__":
    main()
