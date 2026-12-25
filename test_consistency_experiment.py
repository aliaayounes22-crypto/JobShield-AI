"""Offline checks only; no Gemini calls or real consistency measurement."""
import unittest
from unittest.mock import patch
from consistency_experiment import (
    CASES, CATEGORIES, AgentError, checklist_report, analyze_candidate, summary
)

class TestConsistencyExperiment(unittest.TestCase):
    def setUp(self):
        self.message = CASES["CS01"]["message"]
        self.checklist = dict.fromkeys(CATEGORIES, "")
        self.checklist["upfront_fee"] = "pay a registration fee of 450 EGP"
        self.checklist["credential_request"] = "Send us your bank password and one-time verification code"
        self.checklist["no_interview"] = "no interview required"
        self.checklist["missing_employer"] = "We will not disclose the employer name"

    def test_expected_multi_indicator(self):
        report = checklist_report(self.message, self.checklist)
        self.assertEqual(report["risk"], "high")
        self.assertEqual({i["category"] for i in report["indicators"]}, set(CASES["CS01"]["expected"]))
        self.assertEqual(report["verification_status"], "not_verified")

    def test_stable_order(self):
        self.assertEqual(checklist_report(self.message,self.checklist),
                         checklist_report(self.message,dict(reversed(list(self.checklist.items())))))

    def test_reject_missing_key(self):
        self.checklist.pop("unsafe_download")
        with self.assertRaises(AgentError):
            checklist_report(self.message,self.checklist)

    def test_reject_fake_evidence(self):
        self.checklist["upfront_fee"]="Pay 9000 EGP"
        with self.assertRaises(AgentError):
            checklist_report(self.message,self.checklist)

    def test_reject_unknown_key(self):
        self.checklist["verified"]="yes"
        with self.assertRaises(AgentError):
            checklist_report(self.message,self.checklist)

    def test_no_indicators(self):
        self.assertEqual(checklist_report(CASES["CS02"]["message"],dict.fromkeys(CATEGORIES,""))["risk"],"low")

    @patch("consistency_experiment.request_checklist")
    def test_single_call(self, mocked):
        mocked.return_value=self.checklist
        analyze_candidate(self.message,"mock-key")
        mocked.assert_called_once()

    def test_agreement_not_accuracy(self):
        full=checklist_report(self.message,self.checklist)
        partial=checklist_report(self.message,{c:self.checklist[c] if c=="upfront_fee" else "" for c in CATEGORIES})
        rows=[{"variant":"frozen","case":"CS01","report":r} for r in (full,partial)]
        score=summary(rows,["CS01"],2)["frozen"]
        self.assertEqual(score["risk_correct"],2)
        self.assertEqual(score["risk_agreement_pairs"],1)
        self.assertEqual(score["indicator_agreement_pairs"],0)
        self.assertEqual(score["exact_indicator_runs"],1)
        self.assertEqual(score["total_pairs"],1)
if __name__ == "__main__":
    unittest.main()
