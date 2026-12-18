"""Only package the offline benchmark, never a live runtime database."""
import json
from pathlib import Path
root = Path(__file__).resolve().parent
def publish():
    data = {k: json.loads((root / f"route_{k}.json").read_text(encoding="utf-8"))
            for k in ["report", "baseline"]}
    assert [row['query'] for row in data['report']['rows']] == [row['query'] for row in data['baseline']['rows']]
    (root/"web"/"bench-data.js").write_text("window.CIVIC_RUNS="+json.dumps(data,ensure_ascii=False,separators=(",",":"))+";",encoding="utf8")

if __name__ == "__main__":
    publish()
