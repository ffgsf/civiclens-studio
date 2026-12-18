const init = require('sql.js')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const dir=process.argv[2]
const data=require(dir+'/dataset.json')
const reference=require(dir+'/reference.json')
const map = new Map()
global.window = {}
global.localStorage = {getItem:key=>map.get(key),setItem:(k,v)=>map.set(k,v)}
global.initSqlJs=init
global.CIVIC_DATA={...data,db:fs.readFileSync(dir+'/civic_samples_v1.sqlite3').toString('base64')}
require('../web/browser.js')
const {run,api} = window.CivicBrowser
async function runTask(q,opts={}){
  const r=run({role:'operator',question:q,...opts})
  const line=(await r.text()).trim().split('\n\n').pop()
  assert.ok(line.startsWith('event: complete'),line)
  const task=JSON.parse(line.split('\n')[1].slice(6))
  console.log(task.status,task.answer)
  return task
}
async function test(){
  const lib=require('esbuild')
  lib.buildSync({entryPoints:['src/engine.ts'],bundle:true,platform:'node',outfile:dir+'/engine.cjs'})
  const {createEngine}=require(dir+'/engine.cjs')
  const SQL=await init()
  const db=new SQL.Database(Buffer.from(global.CIVIC_DATA.db,'base64'))
  const engine=createEngine(data,db)
  for(const {topic,street,days,expected} of reference) {
    const got=engine.stats(topic,street,days)
    assert.deepEqual(got,expected,JSON.stringify({topic,street,days}))
  }
  console.log('SQLite cross-check passed:',reference.length)
  db.close()
  const first=await runTask('江湾街道近7天夜间施工噪声投诉比上期多了多少？该转给谁，多久反馈？请拟一张核查单。',{simulate:true})
  assert.ok(first.status==='pending'&&first.trace.some(s=>s.state==='warn'))
  assert.equal(first.stats.total,28)
  assert.equal(first.stats.previous,11)
  const path='task/'+first.id+'/decision'
  const a=await api(path,{accept:true,role:'operator'})
  const b=await api(path,{accept:true,role:'operator'})
  assert.deepEqual(a.order,b.order)
  assert.equal((await api('orders?role=operator')).length,1)
  const changed=await runTask('换成近14天呢？',{parent:a.id})
  assert.equal(changed.context.days,14)
  assert.equal(changed.context.street,'江湾街道')
  const pending=await runTask('垃圾堆积，帮我生成一张核查单。')
  const fresh=await runTask('江湾街道',{resume_context:pending.context})
  assert.equal(fresh.draft.team,'环卫清运组')
  const lost=await runTask('夜间施工噪声的内部督办要求是什么？')
  const seen=await runTask('夜间施工噪声的内部督办要求是什么？',{role:'supervisor'})
  assert.equal(lost.status,'clarify')
  assert.equal(seen.docs[0].id,'noise-escalation')
  const spoken=await runTask('江湾街道马路上扔了几个大袋子，一直没人收，已经发臭了，该交给谁处理？')
  assert.equal(spoken.context.topic,'trash')
  const rank=await runTask('近7天全市各街道路灯故障有多少件？哪个街道最多？')
  assert.ok(rank.answer.includes('最高'))
  assert.equal((await runTask('小区电梯里一片漆黑，是哪组负责？')).status,'clarify')
  const scores=await api('evaluate')
  console.log('score',scores.enhanced)
}
test().catch(e=>{console.error(e);process.exitCode=1})
