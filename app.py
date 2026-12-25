"""Local JobShield web interface. Keeps the frozen classifier and the API key server-side."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import sys
from pathlib import Path
import threading
from urllib.parse import urlsplit
import webbrowser
from llm_agent import AgentError, MODEL, analyze_job_llm, read_key

ROOT=Path(__file__).resolve().parent
ASSETS={
    "/":("web/index.html","text/html; charset=utf-8"),
    "/assets/style.css":("web/style.css","text/css; charset=utf-8"),
    "/assets/app.js":("web/app.js","text/javascript; charset=utf-8"),
    "/api/metrics":("reports/public_metrics.json","application/json; charset=utf-8"),
}

def make_server(port, key, analyzer=analyze_job_llm):
    lock=threading.BoundedSemaphore(1)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            # Do not log the posted message or API key.
            pass
        def allowed_host(self):
            return self.headers.get("Host","") in {f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}
        def send_bytes(self,status,body,mime):
            self.send_response(status)
            self.send_header("Content-Type",mime)
            self.send_header("Content-Length",str(len(body)))
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Referrer-Policy","no-referrer")
            self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(body)
        def reply(self,status,obj):
            self.send_bytes(status,json.dumps(obj,ensure_ascii=False).encode("utf-8"),"application/json; charset=utf-8")
        def do_GET(self):
            if not self.allowed_host():return self.reply(403,{"error":"Local host required."})
            path=urlsplit(self.path).path
            if path=="/api/status":
                return self.reply(200,{"mode":"Gemini + Python validation","model":MODEL})
            item=ASSETS.get(path)
            if not item:return self.reply(404,{"error":"Not found."})
            file,mime=item
            try:data=(ROOT/file).read_bytes()
            except OSError:return self.reply(404,{"error":"File missing. Re-extract the UI kit."})
            self.send_bytes(200,data,mime)
        def do_POST(self):
            if not self.allowed_host():return self.reply(403,{"error":"Local host required."})
            origin=self.headers.get("Origin")
            allowed={f"http://127.0.0.1:{self.server.server_port}",f"http://localhost:{self.server.server_port}"}
            if origin and origin not in allowed:return self.reply(403,{"error":"Cross-origin request denied."})
            if self.path!="/api/analyze":return self.reply(404,{"error":"Not found."})
            if self.headers.get("Content-Type","").split(";")[0]!="application/json":return self.reply(415,{"error":"JSON required."})
            try:length=int(self.headers.get("Content-Length","0"))
            except ValueError:return self.reply(400,{"error":"Invalid request."})
            if not 1<=length<=160000:return self.reply(413,{"error":"Message is too large or empty."})
            try:
                payload=json.loads(self.rfile.read(length).decode("utf-8"))
                message=payload["message"]
                if not isinstance(message,str) or not message.strip() or len(message)>20000:raise ValueError()
            except (ValueError,TypeError,KeyError,UnicodeError):
                return self.reply(400,{"error":"Enter a recruitment message of 1–20,000 characters."})
            if not lock.acquire(blocking=False):return self.reply(429,{"error":"One analysis is already running. Please wait."})
            try:
                result=analyzer(message,key,MODEL)
                return self.reply(200,result)
            except AgentError as exc:
                return self.reply(503,{"error":str(exc),"retryable":True})
            except (ValueError,KeyError,TypeError):
                return self.reply(422,{"error":"The model response failed validation; no risk assessment was returned."})
            except Exception:
                return self.reply(500,{"error":"Analysis could not be completed. No assessment was produced."})
            finally:lock.release()
    return ThreadingHTTPServer(("127.0.0.1",port),Handler)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=8765)
    p.add_argument("--no-browser",action="store_true")
    a=p.parse_args()
    if not (ROOT/"web/index.html").is_file():
        sys.exit("UI files missing. Place all files in the JobShield v0.2.1 project.")
    try:
        key=read_key()
        server=make_server(a.port,key)
    except (AgentError,OSError) as exc:sys.exit(f"Cannot start: {exc}")
    url=f"http://127.0.0.1:{server.server_port}/"
    print(f"JobShield AI running locally: {url}")
    print("Keep this terminal open. Press Ctrl+C to stop.")
    if not a.no_browser:webbrowser.open(url)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()

if __name__=="__main__":main()
