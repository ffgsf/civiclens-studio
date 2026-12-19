"""Generate only the static customer preview. Never open a shop database."""
import json
from pathlib import Path
import store
root=Path(__file__).resolve().parent
ui=root/"ui"
dest=root.parent/"web"/"shop"
dest.mkdir(exist_ok=True)
page=(ui/"index.html").read_text(encoding="utf8")
data={"shop":"爪印小店","items":[dict(id=i,name=n,category=c,price=p,stock=s,kind="service" if s is None else "goods",unit=u,icon=a,version=1) for i,n,c,p,s,u,a in store.SAMPLE]}
page=page.replace("<body>","<body data-preview>").replace('<script defer src="./visit.js">','<script defer src="./sample.js"></script><script defer src="./visit.js">')
for k,v in {"index.html":page,"sample.js":"window.PawSample="+json.dumps(data,ensure_ascii=False)+";\n",
            "visit.css":(ui/"visit.css").read_text(encoding="utf8"),
            "visit.js":(ui/"visit.js").read_text(encoding="utf8")}.items():
    (dest/k).write_text(v,encoding="utf8")
