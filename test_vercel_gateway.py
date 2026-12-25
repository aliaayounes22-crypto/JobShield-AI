"""Offline Vercel hosting tests; no real API calls or credentials."""
import base64
from io import BytesIO
import json
import unittest
from wsgiref.util import setup_testing_defaults
from vercel_gateway import make_gateway
from llm_agent import build_report

HOST = "jobshield-test.vercel.app"
ALIAS = "jobshield-preview.vercel.app"
KEY = "mock-key-for-tests"
CODE = "mock-demo-access-code-for-tests"

class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.calls = 0
        self.env = {"VERCEL_PROJECT_PRODUCTION_URL": HOST, "VERCEL_URL": ALIAS,
                    "GEMINI_API_KEY": KEY, "DEMO_ACCESS_CODE": CODE}
        self.gateway = make_gateway(self.env, self.analyze)

    def analyze(self, message, api_key, model):
        self.calls += 1
        self.assertEqual(api_key, KEY)
        return build_report(message, {"indicators": [{"category": "upfront_fee", "evidence": message}]})

    def request(self, host=HOST, path="/", method="GET", auth=True, origin=None):
        env = {}
        setup_testing_defaults(env)
        body = json.dumps({"message": "Pay an upfront fee."}).encode()
        env.update(HTTP_HOST=host, PATH_INFO=path, REQUEST_METHOD=method,
                   CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(body)))
        env["wsgi.input"] = BytesIO(body)
        if origin is not None:
            env["HTTP_ORIGIN"] = origin
        if auth:
            env["HTTP_AUTHORIZATION"] = "Basic " + base64.b64encode(("judge:" + CODE).encode()).decode()
        response = []
        content = b"".join(self.gateway(env, lambda status, headers: response.append((status, dict(headers)))))
        return int(response[0][0].split()[0]), response[0][1], content

    def test_production_and_preview_assets(self):
        for host in (HOST, ALIAS):
            for path in ("/", "/assets/style.css", "/assets/app.js", "/api/metrics", "/api/status"):
                status, headers, content = self.request(host, path)
                self.assertEqual(status, 200)
                self.assertEqual(headers["Cache-Control"], "no-store")
                self.assertNotIn(KEY.encode(), content)
                self.assertNotIn(CODE.encode(), content)

    def test_auth_and_private_files(self):
        self.assertEqual(self.request(auth=False)[0], 401)
        self.assertEqual(self.request(path="/api/analyze", method="POST", auth=False, origin="https://" + HOST)[0], 401)
        for path in ("/llm_agent.py", "/holdout_results_v021.json", "/.env"):
            self.assertEqual(self.request(path=path)[0], 404)
        self.assertEqual(self.calls, 0)

    def test_origin_and_host(self):
        self.assertEqual(self.request("unauthorized.vercel.app")[0], 403)
        self.assertEqual(self.request(ALIAS, "/api/analyze", "POST", origin="https://" + HOST)[0], 403)
        self.assertEqual(self.calls, 0)
        status, _, content = self.request(ALIAS, "/api/analyze", "POST", origin="https://" + ALIAS)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["risk"], "high")
        self.assertEqual(self.request(HOST, "/api/analyze", "POST", origin="https://" + HOST)[0], 429)
        self.assertEqual(self.calls, 1)

    def test_configuration_required(self):
        for missing in ("GEMINI_API_KEY", "DEMO_ACCESS_CODE"):
            env = dict(self.env)
            env.pop(missing)
            with self.assertRaises(RuntimeError):
                make_gateway(env)
        with self.assertRaises(RuntimeError):
            make_gateway({"GEMINI_API_KEY": KEY, "DEMO_ACCESS_CODE": CODE})

if __name__ == "__main__":
    unittest.main()
