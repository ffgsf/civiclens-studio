"""Build a static edition from public synthetic data only. No task history is read."""
import argparse
from base64 import b64encode
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

ROOT=Path(__file__).resolve().parent
WEB=ROOT/'web'
NODE=ROOT/'frontend'/'node_modules'
parser=argparse.ArgumentParser()
parser.add_argument('directory',type=Path)
parser.add_argument('--standalone',type=Path)
opt=parser.parse_args()
out=opt.directory.resolve()
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix='civic-synthetic-') as tmp:
    os.environ['CIVIC_RUNTIME']=tmp
    import analytics, kb
    sample="江湾街道近7天夜间施工噪声投诉比上期多了多少？该转给谁，多久反馈？请拟一张核查单。"
    data=dict(db=b64encode(analytics._database().read_bytes()).decode(),sample=sample,
              docs=kb.catalog("supervisor"),topics=analytics.TOPICS,streets=analytics.STREETS,
              questions=json.loads((ROOT/'knowledge'/'questions.json').read_text(encoding='utf8')),
              routes=kb.ROUTES,date=kb.SNAPSHOT)
read=lambda f:f.read_text(encoding='utf8')
assets={k:read(WEB/k) for k in ['app.js','vault.js','browser.js','style.css','vault.css','mark.svg','city.svg','archive.js']}
assets['db.js']='const CIVIC_DATA='+json.dumps(data,ensure_ascii=False)+';'
if (NODE/'sql.js'/'dist'/'sql-asm.js').is_file():
    assets['sqlite.js']=read(NODE/'sql.js'/'dist'/'sql-asm.js')
    assets['licenses.txt']='\n\n'.join(key+'\n'+read(NODE/key/'LICENSE') for key in ['sql.js','react','react-dom','scheduler'])
else:
    for name in ('sqlite.js','licenses.txt'):
        assets[name]=read(ROOT/'frontend'/'vendor'/name)
html=read(WEB/'index.html').replace('/ui/','./').replace('本地运行','浏览器版').replace('<script src="./vault.js"',
     '<script src="./db.js" defer></script><script src="./sqlite.js" defer></script><script src="./browser.js" defer></script><script src="./vault.js"')
assets['style.css']=assets['style.css'].replace('/ui/city.svg','./city.svg')
for name,content in assets.items():
    (out/name).write_text(content,encoding='utf8')
(out/'civic.html').write_text(html,encoding='utf8')
shutil.copyfile(WEB/'home.html',out/'index.html')
for name in ('home.js','site.css','bench.html','bench.js','bench-data.js','works.html','notes.html','journal.css','tools.html','tools.css'):
    shutil.copyfile(WEB/name, out/name)
for folder in ('studio','lab','write','pocket','outside','palette','drill','agent','create','play','signal','crane','shop','light'):
    for f in (WEB/folder).iterdir():
        if f.suffix in ('.html','.css','.js','.svg'):
            (out/folder).mkdir(exist_ok=True)
            shutil.copyfile(f,out/folder/f.name)
for name in ('light/lucide-license.txt','light/photivra.txt','light/stackblur-license.txt','light/convnet-license.txt','create/harbor.png','create/film/movie.mp4','create/film/README.md','create/film/render.py',
             'play/README.md','signal/README.md','crane/README.md'):
    (out/name).parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(WEB/name,out/name)
if opt.standalone:
    def uri(k):
        return 'data:image/svg+xml;base64,'+b64encode(assets[k].encode()).decode()
    standalone=html.replace('./mark.svg',uri('mark.svg')).replace('href="./index.html"', 'href="#"').replace('title="返回作品集"', 'title="澄见"')
    scripts=re.findall(r'<script src="\./(.*?)" defer></script>',html)
    standalone=re.sub(r'<script src="\./(.*?)" defer></script>','',standalone)
    standalone=re.sub(r'<link rel="stylesheet" href="\./(.*?)">',lambda m:'<style>'+assets[m[1]].replace('./city.svg',uri('city.svg'))+'</style>',standalone)
    js='\n'.join('<script>'+assets[k].replace('</script','<\\/script')+'\n</script>' for k in scripts)
    standalone=standalone.replace('</body>','<script type="text/plain" id="licenses">'+assets['licenses.txt']+'</script>'+js+'</body>')
    opt.standalone.write_text(standalone,encoding='utf8')
print('Static build:',out,len(data['docs']),'sections')
