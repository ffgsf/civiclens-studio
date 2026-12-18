"""Double-click launch helper for a single local, reusable process."""
import argparse
import http.client
import json
import os
from pathlib import Path
import socket
import threading
import time
import webbrowser

os.environ["LANGSMITH_TRACING"] = "false"
os.environ["LANGCHAIN_TRACING_V2"] = "false"
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
os.chdir(Path(__file__).resolve().parent)


def exists(port):
    conn = http.client.HTTPConnection("127.0.0.1",port,timeout=.4)
    try:
        conn.request("GET","/api/health")
        res = conn.getresponse()
        return res.status == 200 and json.loads(res.read(1024)).get("app") == "CivicLens"
    except (ValueError, OSError, http.client.HTTPException, AttributeError):
        return False
    finally:
        conn.close()


def launch():
    parser=argparse.ArgumentParser()
    parser.add_argument("--no-browser",action="store_true")
    parser.add_argument("--port",type=int,default=8765)
    opt=parser.parse_args()
    for port in range(opt.port, opt.port+20):
        url=f"http://127.0.0.1:{port}/"
        sock = socket.socket()
        try:
            sock.bind(("127.0.0.1",port))
            break
        except OSError:
            sock.close()
            if exists(port):
                print("CivicLens is running: "+url,flush=True)
                if not opt.no_browser:
                    webbrowser.open(url)
                return
    else:
        raise SystemExit("No free local port found.")
    print("CivicLens  |  "+url+"  |  Starting...  Ctrl+C to stop.", flush=True)
    import uvicorn
    from app import app

    def open_browser():
        for _ in range(60):
            if exists(port):
                webbrowser.open(url)
                return
            time.sleep(.25)

    if not opt.no_browser:
        threading.Thread(target=open_browser,daemon=True).start()
    server=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=port,log_level="warning",access_log=False))
    server.run(sockets=[sock])


if __name__=="__main__":
    launch()
