"""Roundtrip a pending task through three distinct processes, using a disposable DB."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

def verify():
    with tempfile.TemporaryDirectory(prefix="civic-restart-") as path:
        env=dict(os.environ,CIVIC_RUNTIME=path,DEEPSEEK_API_KEY="",DEEPSEEK_KEY_FILE="",PYTHONUTF8="1")
        def phase(action):
            code="import workflow as w,json; r="+action+";print(json.dumps([r['id'],r['status'],r.get('stats',{}).get('total'),r.get('order',{}).get('code'),len(w.listing('operator',True)),r['trace']]))"
            data=subprocess.check_output([sys.executable,"-B","-c",code],env=env,cwd=Path(__file__).parent,timeout=70)
            row=json.loads(data.decode().splitlines()[-1])
            print(row[1:5],flush=True)
            return row
        draft=phase("w.run(w.DEMO,simulate=True)")
        assert draft[1:5]==["pending",28,None,0],draft[-1]
        accept=f"w.decide({draft[0]!r},'operator',True)"
        approved=phase(accept)
        repeat=phase(accept)
        assert approved[1]=="approved" and approved[3] and repeat[:5]==approved[:5] and repeat[4]==1
        print("3 processes, 1 receipt")
if __name__=="__main__":
    verify()
