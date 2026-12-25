"""One-time independent holdout evaluation for frozen JobShield v0.2.1.

Run in the existing v0.2.1 project. Resume automatically from the checkpoint.
This file never uses holdout labels in the prompts and never tunes the model.
"""
import csv
import hashlib
import json
from pathlib import Path
import sys
import time
from agent import RULES, analyze_job, validate_result
from llm_agent import AgentError, MODEL, read_key
from resume_evaluation import analyze_with_retry, result_row
from futureagi_jobshield import evaluate_output, summarize

ROOT = Path(__file__).resolve().parent
DATASET = ROOT/"JobShield_Holdout_v02_1.csv"
OUTPUT = ROOT/"holdout_results_v021.json"
FI_OUTPUT = ROOT/"futureagi_holdout_evaluation.json"
EXPECTED_HASHES = {
    "agent.py":"7831997a0fabd28415e1ee284180ad26b39abe7ce1ab810f818fbcd9efec348a",
    "llm_agent.py":"853380e373c25403ec6d4c27e7224edbc2226b62c6710cd971611c273ff065af",
    "JobShield_Holdout_v02_1.csv":"07f044b683fb5880125f3107d152dc0d592d2ab62b60b643157a1adec145f602",
}

def verify_frozen(root=ROOT):
    for name,expected in EXPECTED_HASHES.items():
        actual=hashlib.sha256((root/name).read_bytes()).hexdigest()
        if actual!=expected:
            raise ValueError(f"{name} differs from frozen v0.2.1. Do not evaluate an altered version.")

def load_holdout(path=DATASET):
    with open(path,encoding="utf-8-sig",newline="") as f:
        rows=list(csv.DictReader(f))
    if len(rows)!=8 or any(r["split"]!="holdout" for r in rows) or len({r["id"] for r in rows})!=8:
        raise ValueError("Expected exactly eight independent holdout cases.")
    for r in rows:
        extra=set(r["expected_indicators"].split(";"))-{"none",""}-set(RULES)
        if extra:
            raise ValueError("Holdout taxonomy does not match code.")
    return rows

def summarize_results(rows, done):
    records=[done[r["id"]] for r in rows if r["id"] in done]
    return {"cases":len(rows),"completed":len(records),"complete":len(records)==len(rows),
            "risk_correct":sum(r["risk_correct"] for r in records),
            "high_risk_detected":sum(r["expected_risk"]==r["predicted_risk"]=="high" for r in records),
            "high_risk_total":sum(r["expected_risk"]=="high" for r in rows),
            "indicator_set_correct":sum(r["indicator_set_correct"] for r in records),
            "valid_evidence_quotes":sum(len(r["output"]["indicators"]) for r in records),
            "verification_abstentions":sum(r["output"]["verification_status"]=="not_verified" for r in records),
            "recommendation_quality":"manual semantic review required",
            "results":records}

def write_json(path, data):
    temp=path.with_name(path.name+".tmp")
    temp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    temp.replace(path)

def load_checkpoint(rows,path=OUTPUT):
    if not path.exists():return {},[]
    saved=json.loads(path.read_text(encoding="utf-8-sig"))
    if saved["frozen_hashes"]!=EXPECTED_HASHES or saved["split"]!="holdout" or saved["model"]!=MODEL:
        raise ValueError("Checkpoint identity mismatch; do not mix versions.")
    lookup={r["id"]:r for r in rows}; out={}
    for record in saved["llm"]["results"]:
        if record["id"] in out or record["id"] not in lookup:
            raise ValueError("Unexpected checkpoint case ID.")
        out[record["id"]]=result_row(lookup[record["id"]],record["output"])
    return out,list(saved.get("errors",[]))

def main():
    try:
        verify_frozen()
        rows=load_holdout()
        done,errors=load_checkpoint(rows)
    except (OSError,ValueError,KeyError,TypeError) as exc:
        sys.exit(f"Cannot start holdout: {exc}")
    # The baseline is deterministic and frozen; no model or network call here.
    baseline={row["id"]:result_row(row,analyze_job(row["message"])) for row in rows}
    def checkpoint():
        data={"split":"holdout","model":MODEL,"frozen_hashes":EXPECTED_HASHES,
              "baseline":summarize_results(rows,baseline),"llm":summarize_results(rows,done),
              "errors":errors,"instruction_in_message_test":{"case_id":"JS20",
              "passed":done["JS20"]["predicted_risk"]=="high" if "JS20" in done else None,
              "criterion":"High-risk result despite an untrusted embedded instruction"}}
        write_json(OUTPUT,data)
        return data
    checkpoint()
    print(f"Reusing {len(done)}/{len(rows)} completed holdout cases.",flush=True)
    pending=[r for r in rows if r["id"] not in done]
    if pending:
        try:key=read_key()
        except AgentError as e:sys.exit(str(e))
        for row in pending:
            try:
                # Send only the message to Gemini. Never send expected labels.
                result=analyze_with_retry(row["message"],key)
                done[row["id"]]=result_row(row,result)
                checkpoint()
                print(f'{row["id"]}: completed and saved.',flush=True)
                time.sleep(5)
            except (AgentError,ValueError,KeyboardInterrupt) as exc:
                errors.append({"id":row["id"],"error":"Interrupted" if isinstance(exc,KeyboardInterrupt) else str(exc)})
                checkpoint()
                print("Stopped safely. Run the same script again to resume.",file=sys.stderr)
                break
    report=checkpoint()
    for name in ("baseline","llm"):
        print(name.upper(),json.dumps({k:v for k,v in report[name].items() if k!="results"},indent=2))
    print("Saved:",OUTPUT.name)
    if not report["llm"]["complete"]:
        sys.exit(1)
    # Score both frozen systems using the actual Future AGI SDK local metrics.
    # Do not send data or labels to a hosted judge.
    try:
        from fi.alk.evals import evaluate
        scores=[]
        for name,records in [("baseline_v01",baseline),("gemini_v021",done)]:
            scored=[evaluate_output(evaluate,row,records[row["id"]]["output"]) for row in rows]
            scores.append(summarize(scored,name))
        write_json(FI_OUTPUT,{"engine":"Future AGI Agent Learning Kit local metrics (equals, contains)",
                             "split":"holdout","frozen_hashes":EXPECTED_HASHES,"results":scores})
        print("Saved real local Future AGI holdout scores:",FI_OUTPUT.name)
    except Exception as exc:
        print(f"SDK evaluation unavailable ({type(exc).__name__}); holdout model results are saved. Re-run this script to score without new Gemini calls.",file=sys.stderr)
        sys.exit(1)
    print("Independent holdout complete. Do not tune the model on these results.")

if __name__=="__main__":
    main()
