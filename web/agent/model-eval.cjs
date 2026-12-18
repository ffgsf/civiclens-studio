'use strict';
// This opt-in CLI only sends the predefined synthetic goals to loopback.
const {cases}=require('./eval.cjs');
async function main(){
 const url='http://127.0.0.1:8765/api/desk/';
 const info=await (await fetch(url+'status',{redirect:'error'})).json();
 if(!info.local||info.desk!==1)throw Error('需要启动本地千问版，未执行模型评测。');
 let count=0,hit=0;
 for(const item of cases.filter(t=>t.expect.kind==='ready'&&t.expect.skills.length===1)){
  const r=await fetch(url+'choose',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
   headers:{'Content-Type':'application/json'},body:JSON.stringify({goal:item.goal})});
  if(!r.ok)throw Error('模型服务不可用，停止。');
  const data=await r.json(),expected=item.expect.skills[0],ok=data.ok&&data.choice===expected;
  if(ok)hit++;count++;
  console.log(item.id,expected,data.choice||data.reason,data.ms+'ms',ok?'✓':'×');
 }
 console.log('本地模型单技能命中 '+hit+'/'+count+'。仅限开发集的单技能请求。');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
