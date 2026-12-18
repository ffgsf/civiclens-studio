"""Independent challenge set for the routing stage. Keep all misses in the report."""
import os
import json
import statistics
import tempfile
from math import ceil
from time import perf_counter
from datetime import datetime
from pathlib import Path

# 'other' means the topic is unsupported. This is not a full-answer benchmark.
CHALLENGES=[
    ("江湾街道在修新楼，凌晨混凝土车一直浇筑，吵得睡不着，谁管？","noise"),
    ("青禾街道有工地整夜作业，应该由哪组负责？","noise"),
    ("晚上两点楼下在建大楼还在钻孔，该找谁？","noise"),
    ("星湖街道工地半夜打桩要登记哪些材料？","noise"),
    ("云栖街道人行道上放了一堆烂菜和塑料袋，好几天没人收，怎么处理？","trash"),
    ("垃圾桶满了该转哪一组？","trash"),
    ("长风街道废物堆成小山，已经有味道了，谁管？","trash"),
    ("环卫车今天漏掉了几个桶，袋子都冒出来了，谁负责？","trash"),
    ("星湖街道有两盏路灯不亮，多久反馈？","light"),
    ("小区门口夜里整排灯都灭了，行人看不见，报给谁？","light"),
    ("长风街道马路边的街灯总是一闪一闪，怎么办？","light"),
    ("过街天桥下灯杆歪斜，登记要哪些材料？","light"),
    ("江湾街道一辆车横在人行道上，无法推婴儿车通过，找谁？","parking"),
    ("车辆违停需要什么材料？","parking"),
    ("有车堵住人行道了，谁能来管？","parking"),
    ("几台面包车停在斑马线上不走，应该转给谁？","parking"),
    ("青禾街道路面积水，多久能得到反馈？","water"),
    ("暴雨后井盖旁边全是水，过马路得蹚过去，怎么处理？","water"),
    ("最近七天星湖街道有多少排水问题？","water"),
    ("下完雨整个路口一片汪洋，要转给谁？","water"),
    ("行道树枝叶遮住了指示牌，谁处理？","tree"),
    ("梧桐的枝条把窗户都挡了，谁来剪一下？","tree"),
    ("近7天云栖街道绿化养护投诉有多少？","tree"),
    ("长风街道的灌木长到人行道上了，哪个小组管？","tree"),
    ("邻居夜里开着音响唱歌，怎么办？","other"),
    ("我的快递三天没更新怎么办？","other"),
    ("地铁今天准点吗？","other"),
    ("小区电梯里一片漆黑，是哪组负责？","other"),
    ("隔壁小区有流浪猫，如何领养？","other"),
    ("江湾街道这周蛋糕店有折扣吗？","other"),
]


def run():
    with tempfile.TemporaryDirectory(prefix="cl-eval-") as path:
        os.environ["CIVIC_RUNTIME"]=path
        import workflow as w
        import local_llm
        if not w.model_ready():
            raise SystemExit("请先按 MODEL.md 准备本地推理环境，再进行对照试验。")
        # Warm up separately. Keep import, file IO and approval out of the timing.
        warm=local_llm.classify("路灯故障",[*w.data.TOPICS.values(),"其他"])
        if not warm["ok"]: raise SystemExit(warm["reason"])
        rows=[]
        for q,label in CHALLENGES:
            row={"query":q,"expected":label}
            for mode in ["rule","qwen","auto"]:
                t=perf_counter()
                result=w.plan({"question":q,"role":"operator","parent":{},"llm":mode!="rule",
                               "policy":"all" if mode=="qwen" else "auto"})
                pred=result["context"]["topic"] if result["status"]=="running" else ""
                row[mode]=dict(pred=pred or "other",ok=(pred or "other")==label,
                               ms=round((perf_counter()-t)*1000,2),path=result["trace"][-1]["detail"])
            rows.append(row)
            print(len(rows),label,row['rule']['pred'],row['qwen']['pred'],flush=True)
        summary={}
        for mode in ["rule","qwen","auto"]:
            times=sorted(r[mode]["ms"] for r in rows)
            summary[mode]=dict(hit=sum(int(r[mode]["ok"]) for r in rows),
                               model_calls=sum(r[mode]['path'].startswith(('本地模型分类','分类不确定','分类不可用')) for r in rows),
                               median=round(statistics.median(times),2),p95=times[ceil(.95*len(times))-1])
        output=dict(day=datetime.now().date().isoformat(),model=warm["model"],topics=w.data.TOPICS,summary=summary,rows=rows)
        Path("route_report.json").write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding="utf8")
        print(summary)
        w._CHECKPOINTS.conn.close()


if __name__=="__main__":
    run()
