import {createEngine} from './engine'
import type {SqlJsStatic} from 'sql.js'
declare const initSqlJs: ()=>Promise<SqlJsStatic>
declare const CIVIC_DATA: {db:string; streets:string[]; topics:Record<string,string>; routes:Record<string,{team:string,hours:number}>;sample:string;docs:any[];date:string}
type Bag=Record<string,any>
type Step={name:string;detail:string;state:string;ms:number}
const data=CIVIC_DATA
const ready=initSqlJs().then(SQL=>{
  const bytes=Uint8Array.from(atob(data.db),ch=>ch.charCodeAt(0))
  const db=new SQL.Database(bytes)
  db.exec('PRAGMA query_only=ON')
  return createEngine(data,db)
})
const when=()=>new Date().toLocaleString('sv-SE').replace(' ','T')
function key(role:string){return 'civic-browser-tasks-v1-'+role}
function list(role:string):Bag[]{return JSON.parse(localStorage.getItem(key(role))||'[]')}
function store(run:Bag){
  const next=[run,...list(run.role).filter(x=>x.id!==run.id)]
  try{localStorage.setItem(key(run.role),JSON.stringify(next))}
  catch{throw Error('当前浏览器存储空间不足，请导出存档后换浏览器。')}
}
function get(id:string,role:string){
  const r=list(role).find(x=>x.id===id)
  if(!r)throw Error('找不到此角色的任务')
  return r
}
const elapsed=(t:number)=>Math.round((performance.now()-t)*10)/10
const lookup=(id:string,role:string)=>data.docs.find(d=>d.id===id&&(d.scope==='operator'||role==='supervisor'))
function decide(task:Bag,accept:boolean){
  const t=performance.now()
  if(task.decision===accept)return task
  if(task.status!=='pending')throw Error('此任务不在等待确认状态，请刷新历史记录。')
  const d=task.draft
  if(accept&&lookup(d.reference,task.role)?.version!==d.version)throw Error('依据已更新，请重新执行')
  task.status=accept?'approved':'cancelled'; task.decision=accept
  if(accept) task.order={...d,code:'CL-'+task.id.slice(0,8).toUpperCase(),created:when(),role:task.role,run_id:task.id}
  task.trace.push({name:accept?'确认入库':'已取消',state:accept?'ok':'stop',ms:elapsed(t),
    detail:accept?'浏览器本地核查单 '+task.order.code:'未创建核查单'})
  store(task);return task
}
async function api(path:string,body?:Bag){
  const engine=await ready
  const [name,params]=path.split('?'),args=new URLSearchParams(params)
  const role=args.get('role')||body?.role||'operator'
  if(name==='info')return {browser:true,model:false,sample:data.sample,engine:'浏览器 SQLite · BM25 + TF-IDF 分类 + 规则重排',
    size:engine.stats().size,count:engine.search('',role).length,date:data.date,topics:data.topics,streets:data.streets}
  if(name==='history')return list(role).slice(0,60)
  if(name==='orders')return list(role).filter(x=>x.order).map(x=>x.order)
  if(name.startsWith('task/')){
    const task=get(name.split('/')[1],role)
    if(name.endsWith('/decision'))return decide(task,body?.accept===true)
    return task
  }
  if(name==='knowledge'){
    const q=args.get('q')||'',rs=engine.search(q,role,args.get('baseline')==='true')
    return q?rs.slice(0,6):rs
  }
  if(name==='evaluate')return engine.evaluate()
  throw Error('该功能需要本机完整服务。')
}
async function execute(payload:Bag,publish:(s:Step)=>void){
  const e=await ready
  const {role,question:q,simulate}=payload
  const parent=payload.parent?get(payload.parent,role).context:payload.resume_context
  const trace:Step[]=[]
  let t=performance.now()
  const step=(name:string,detail:string,state='ok')=>{
    const v={name,detail,state,ms:elapsed(t)}
    trace.push(v);publish(v);t=performance.now()
  }
  const c=e.infer(q,parent)
  const task:Bag={id:crypto.randomUUID().replaceAll('-',''),question:q,created:when(),role,context:c,parent:parent||{},
    llm:false,simulate,trace,docs:[],browser:true,status:'done',answer:''}
  if(c.internal&&role!=='supervisor')c.issue='受理员无权查询内部督办指引。请切换到主管演示身份后再试。'
  if(c.issue){
    task.status='clarify';task.answer=c.issue;step('范围校验',c.issue,'stop');store(task);return task
  }
  const location=c.street||'全市',title=data.topics[c.topic]||'全部类型'
  step('任务解析',c.method+(c.method.includes('TF-IDF')?' · 相似度 '+c.confidence:'')+' · '+location+' · '+title+(c.stats?' · 近 '+c.days+' 天':''))
  const docs:Bag[]=[]
  const keys=new Set<string>()
  if(c.topic&&(!c.metric||c.guide||c.internal||c.evidence)){
    keys.add(c.internal?'escalation':c.evidence?'evidence':'route')
    if(c.guide||c.create)keys.add('route')
    const hits=e.search(c.internal||c.evidence?q:title+' 转给谁 反馈时限',role,false,c.topic)
    for(const kind of keys){
      const hit=hits.find(x=>x.kind===kind&&x.topic===c.topic)||lookup(c.topic+'-'+kind,role)
      if(hit)docs.push(hit)
    }
  }
  if(c.stats||c.metric){
    const key=/办结|逾期/.test(q)?'status':/排名|最多/.test(q)?'rank':/比|增长|变化|多了|少了/.test(q)?'growth':'window'
    docs.push(lookup('metric-'+key,role))
  }
  task.docs=docs
  step('核对指引','BM25 与有效段落筛选 · 引用 '+docs.length+' 段')
  const sentences:string[]=[]
  if(c.stats){
    for(let attempt=0;attempt<2;attempt++){
      try{
        if(simulate&&!attempt)throw Error('模拟首次超时')
        task.stats=e.stats(c.topic,c.street,c.days);break
      }catch(err){
        if(attempt)throw err
        step('统计重试',(err as Error).message+' · 只读工具重试一次','warn')
      }
    }
    const s=task.stats,diff=s.total-s.previous
    step('统计工单','SQLite · 本期 '+s.total+' 件 / 上期 '+s.previous+' 件')
    const change=s.previous?(diff?'比上期'+(diff>0?'增加':'减少')+' '+Math.abs(diff)+' 件（'+(diff>0?'+':'')+s.change+'%）':'与上期持平'):'上期为 0，不计算环比'
    sentences.push(location+'近 '+c.days+' 天受理'+title+'诉件 '+s.total+' 件，'+change+'。')
    if(/办结|逾期/.test(q))sentences.push('已办结 '+s.closed+' 件，办结率 '+(s.total?s.rate+'%':'无可用分母')+'，未结逾期 '+s.overdue+' 件。')
    if(!c.street&&s.total&&/哪|排名|最多/.test(q)){
      const top=s.ranking[0].count
      sentences.push('受理量最高的是'+s.ranking.filter((x:Bag)=>x.count===top).map((x:Bag)=>x.name).join('、')+'（'+top+' 件）。')
    }
  }
  const guide=docs.find(d=>d.kind==='route'),route=guide&&data.routes[c.topic]
  if(route)sentences.push('建议转'+route.team+'，'+route.hours+' 个自然小时内首次反馈。')
  for(const doc of docs)if(['escalation','evidence'].includes(doc.kind)||(c.metric&&doc.kind==='metric'))sentences.push(doc.text)
  task.answer=sentences.join('')||'缺少可核验依据，请补充主题。'
  if(c.create&&guide&&route&&c.street){
    task.draft={title:location+' · '+title+'核查',street:location,topic:title,...route,reference:guide.id,version:guide.version,note:task.answer}
    task.status='pending';step('生成核查草稿','等待人工确认，尚未写入')
  }else step('汇总结果','按查询结果与当前指引整理')
  store(task);return task
}
function run(payload:Bag){
  const stream=new ReadableStream<Uint8Array>({async start(controller){
    const send=(name:string,x:any)=>controller.enqueue(new TextEncoder().encode('event: '+name+'\ndata: '+JSON.stringify(x)+'\n\n'))
    try{send('complete',await execute(payload,ev=>send('step',ev)))}
    catch(err){send('failure',(err as Error).message)}
    finally{controller.close()}
  }})
  return new Response(stream)
}
// Keep the assistant read-only. Opening it never creates a saved civic run.
async function observe(name:string,topic:string,street:string,days:number) {
  if (!Object.hasOwn(data.topics,topic) || (street && !data.streets.includes(street)) ||
      !Number.isInteger(days) || days<1 || days>30) throw Error('请检查统计条件')
  const engine=await ready
  if(name==='query_tickets')return engine.stats(topic,street,days)
  if(name==='search_guides')return {hits:engine.search(data.topics[topic]+' 转给谁 反馈时限','operator',false,topic).slice(0,3)}
  throw Error('此工具未开放')
}
Object.assign(window,{CivicBrowser:{api,run,observe}})
