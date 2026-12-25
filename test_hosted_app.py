"""Offline hosted-demo tests. No provider or hosting requests."""
import base64
from io import BytesIO
import json
import unittest
from wsgiref.util import setup_testing_defaults
from hosted_app import make_app, MAX_REQUESTS_PER_HOUR
from llm_agent import build_report, AgentError

HOST = "test.onrender.com"
CODE = "mock-demo-access-code-for-offline-tests"
KEY = "mock-provider-key-not-real"

class HostedTests(unittest.TestCase):
    def setUp(self):
        self.now = 1
        self.calls = 0
        self.app = make_app(KEY, CODE, HOST, self.analyze, lambda: self.now)
    def analyze(self, message, key, model):
        self.calls += 1
        self.assertEqual(key, KEY)
        if message == "simulate error":
            raise AgentError("provider error")
        return build_report(message, {"indicators": [{"category":"upfront_fee","evidence":message}] if "fee" in message else []})
    def request(self, path="/", method="GET", content=None, auth=CODE, origin="https://" + HOST, host=HOST):
        env = {}
        setup_testing_defaults(env)
        env.update(PATH_INFO=path, REQUEST_METHOD=method, HTTP_HOST=host, HTTP_ORIGIN=origin)
        if auth is not None:
            env["HTTP_AUTHORIZATION"] = "Basic " + base64.b64encode(("judge:" + auth).encode()).decode()
        if content is not None:
            body=json.dumps(content).encode()
            env.update(CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(body)))
            env["wsgi.input"] = BytesIO(body)
        recorded = []
        raw = b"".join(self.app(env, lambda status, headers: recorded.append((status, dict(headers)))))
        return int(recorded[0][0].split()[0]), recorded[0][1], raw
    def test_health_is_public(self):
        self.assertEqual(self.request("/healthz",auth=None)[0],200)
        self.assertEqual(self.calls,0)
    def test_access_gate(self):
        status,headers,_=self.request(auth=None)
        self.assertEqual(status,401)
        self.assertIn("WWW-Authenticate",headers)
        self.assertEqual(self.request(auth="wrong")[0],401)
        self.assertEqual(self.request("/api/metrics",auth=None)[0],401)
        self.assertEqual(self.request("/api/analyze","POST",{"message":"fee"},auth=None)[0],401)
        self.assertEqual(self.calls,0)
    def test_assets_and_no_secrets(self):
        for path in ("/","/assets/app.js","/assets/style.css","/api/metrics","/api/status"):
            status,headers,body=self.request(path)
            self.assertEqual(status,200)
            self.assertEqual(headers["Cache-Control"],"no-store")
            self.assertNotIn(KEY.encode(),body)
            self.assertNotIn(CODE.encode(),body)
        self.assertIn(b"Hosted judge demo",self.request()[2])
    def test_invalid_host_and_origin(self):
        self.assertEqual(self.request(host="invalid.example")[0],403)
        self.assertEqual(self.request("/api/analyze","POST",{"message":"fee"},origin="https://other.example")[0],403)
        self.assertEqual(self.calls,0)
    def test_high_risk(self):
        status,_,body=self.request("/api/analyze","POST",{"message":"Please pay a fee."})
        self.assertEqual(status,200)
        report=json.loads(body)
        self.assertEqual(report["risk"],"high")
        self.assertEqual(report["verification_status"],"not_verified")
    def test_empty_message(self):
        self.assertEqual(self.request("/api/analyze","POST",{"message":""})[0],400)
        self.assertEqual(self.calls,0)
    def test_temporary_error(self):
        status,_,body=self.request("/api/analyze","POST",{"message":"simulate error"})
        self.assertEqual(status,503)
        self.assertNotIn(b"risk",body)
        self.assertNotIn(b"provider error",body)
    def test_throttle_and_hourly_cap(self):
        for _ in range(MAX_REQUESTS_PER_HOUR):
            self.now += 4
            self.assertEqual(self.request("/api/analyze","POST",{"message":"typical vacancy"})[0],200)
            self.assertEqual(self.request("/api/analyze","POST",{"message":"typical vacancy"})[0],429)
        self.now+=4
        self.assertEqual(self.request("/api/analyze","POST",{"message":"typical vacancy"})[0],429)
        self.assertEqual(self.calls,MAX_REQUESTS_PER_HOUR)
        self.now+=3600
        self.assertEqual(self.request("/api/analyze","POST",{"message":"typical vacancy"})[0],200)

if __name__=="__main__":
    unittest.main()
