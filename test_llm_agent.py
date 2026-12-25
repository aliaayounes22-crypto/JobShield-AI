"""Tests use mocked data only. They do not call Gemini or measure its accuracy."""
import unittest
from unittest.mock import patch
from llm_agent import AgentError, analyze_job_llm, build_report, validate_message

class TestLLM(unittest.TestCase):
    message = "Pay 300 EGP before your interview."
    detection = {"indicators": [{"category": "upfront_fee", "evidence": "Pay 300 EGP"}]}

    def test_grounded_high(self):
        r = build_report(self.message, self.detection)
        self.assertEqual(r["risk"], "high")
        self.assertEqual(r["verification_status"], "not_verified")

    def test_fake_quote_rejected(self):
        with self.assertRaises(AgentError):
            build_report(self.message, {"indicators":[{"category":"upfront_fee","evidence":"Pay 900 EGP"}]})

    def test_unknown_category_rejected(self):
        with self.assertRaises(AgentError):
            build_report(self.message, {"indicators":[{"category":"definite_fraud","evidence":"Pay 300 EGP"}]})

    def test_no_flags_low(self):
        self.assertEqual(build_report("Apply with CV.", {"indicators":[]})["risk"], "low")

    def test_medium(self):
        self.assertEqual(build_report("No interview needed.", {"indicators":[{"category":"no_interview","evidence":"No interview needed"}]})["risk"], "medium")

    def test_false_verification_rejected(self):
        with self.assertRaises(AgentError):
            build_report(self.message, {"indicators":[], "verification_status":"verified"})

    def test_duplicate_rejected(self):
        with self.assertRaises(AgentError):
            build_report(self.message, {"indicators": self.detection["indicators"]*2})

    def test_blank_rejected(self):
        with self.assertRaises(AgentError):
            validate_message(" ")

    @patch("llm_agent.request_indicators")
    def test_mocked_integration(self, mocked):
        mocked.return_value = self.detection
        self.assertEqual(analyze_job_llm(self.message, "mock-key")["risk"], "high")
        mocked.assert_called_once()

if __name__ == "__main__":
    unittest.main()
