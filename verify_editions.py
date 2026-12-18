"""Compare browser SQL outputs to their Python reference. No production history read."""
from pathlib import Path
import tempfile
import os
import json
import subprocess

ROOT=Path(__file__).resolve().parent
if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='civic-compare-') as folder:
        os.environ['CIVIC_RUNTIME']=folder
        import analytics
        import kb
        root=Path(folder)
        def write(name,value):
            (root/name).write_text(json.dumps(value,ensure_ascii=False),encoding="utf8")
        write("dataset.json",dict(topics=analytics.TOPICS,streets=analytics.STREETS,docs=kb.catalog("supervisor"),
                                  routes=kb.ROUTES,questions=json.loads((kb.CORPUS/"questions.json").read_text(encoding="utf8"))))
        write("reference.json",[
            dict(street=s,topic=t,days=d,expected=analytics.stats(t,s,d))
            for s in ["",*analytics.STREETS] for t in ["",*analytics.TOPICS] for d in range(1,31)
        ])
        subprocess.run(["node","crosscheck.cjs",str(root)],cwd=ROOT/'frontend',check=True)
