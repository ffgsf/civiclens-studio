import React, {useState, useRef} from 'react'
import {createRoot, Root} from 'react-dom/client'

type Role = "operator"|"supervisor"
type Filters = {street:string,topic:string,days:number,stats:boolean,pending:boolean}
type Trace = {name:string,detail:string,ms:number,state:string}
type Run = {id:string,role:Role,question:string,parent:Partial<Filters>,context:Filters,
  simulate:boolean,llm:boolean,trace:Trace[],status:string,answer:string,order?:{code:string}}
type Save = {format:"CivicLens/1",name:string,saved:string,role:Role,taskId:string,question:string,
  parent:Partial<Filters>,simulate:boolean,llm:boolean,report:{status:string,answer:string,trace:Trace[],receipt:string}}
type Props = {run:Run,topics:Record<string,string>,streets:string[],labels:Record<string,string>,
  restore:(a:Save,mode:"auto"|"replay")=>Promise<void>,notify:(s:string)=>void}

function ensure(ok:unknown):asserts ok { if(!ok)throw Error("存档格式或数据范围不符，请选择由澄见导出的 JSON 文件。") }
function validText(x:unknown,len:number):x is string {return typeof x==="string"&&x.length<=len}
function filters(p:Partial<Filters>|undefined,props:Props):Partial<Filters>{
  if(!p||!Object.keys(p).length)return {}
  ensure(typeof p.topic==="string"&&(!p.topic||Object.hasOwn(props.topics,p.topic)))
  ensure(typeof p.street==="string"&&(!p.street||props.streets.includes(p.street)))
  ensure(Number.isInteger(p.days)&&p.days!>=1&&p.days!<=30)
  return {topic:p.topic,street:p.street,days:p.days,stats:p.stats===true,pending:p.pending===true}
}
// Never deserialize executable state. Only the allowlisted input fields travel back to the engine.
function parse(raw:string,props:Props):Save{
  ensure(raw.length<=65536)
  const x=JSON.parse(raw)
  ensure(x?.format==="CivicLens/1"&&validText(x.name,48)&&x.name.trim()&&validText(x.saved,36)&&Number.isFinite(Date.parse(x.saved)))
  ensure(["operator","supervisor"].includes(x.role)&&validText(x.taskId,32)&&/^[a-f0-9]{32}$/.test(x.taskId))
  ensure(validText(x.question,320)&&x.question.trim()&&typeof x.simulate==="boolean"&&typeof x.llm==="boolean")
  const r=x.report
  ensure(validText(r?.answer,4096)&&validText(r.receipt,64)&&validText(r.status,20)&&Object.hasOwn(props.labels,r.status))
  ensure(Array.isArray(r.trace)&&r.trace.length<40)
  const trace=r.trace.map((e:Trace)=>{
    ensure(validText(e.name,80)&&validText(e.detail,1024)&&validText(e.state,20)&&Number.isFinite(e.ms)&&e.ms>=0)
    return {name:e.name,detail:e.detail,state:e.state,ms:e.ms}
  })
  return {format:x.format,name:x.name,saved:x.saved,role:x.role,question:x.question,taskId:x.taskId,
    parent:filters(x.parent,props),simulate:x.simulate,llm:x.llm,report:{answer:r.answer,receipt:r.receipt,status:r.status,trace}}
}
function download(s:Save){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:"application/json"}))
  a.download="CivicLens-"+s.name.replace(/[^a-z0-9\u4e00-\u9fff_-]/gi,"_")+".json"
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function Vault(props:Props){
  const {run,topics,labels}=props
  const key="civic-vault-v1-"+run.role
  const input=useRef<HTMLInputElement>(null)
  const [saves,setSaves]=useState<Save[]>(()=>{
    try{return (JSON.parse(localStorage.getItem(key)||'[]') as Save[]).map(s=>parse(JSON.stringify(s),props)).filter(s=>s.role===run.role)}
    catch{return []}
  })
  const [name,setName]=useState([run.context.street||'全市',topics[run.context.topic]||'综合研判',labels[run.status]].join(' · '))
  const [selected,select]=useState(0)
  const [message,tell]=useState('')
  const [working,lock]=useState(false)
  const item=saves[selected]
  function add(s:Save){
    const next=[s,...saves.filter(t=>t.taskId!==s.taskId||t.saved!==s.saved)]
    try{localStorage.setItem(key,JSON.stringify(next))}
    catch{throw Error("浏览器存储不足或不可用，请直接导出当前进度。")}
    setSaves(next);select(0)
  }
  function snapshot():Save{
    if(!name.trim())throw Error("请输入存档名称。")
    return {format:"CivicLens/1",name:name.trim(),saved:new Date().toISOString(),role:run.role,
      taskId:run.id,question:run.question,parent:filters(run.parent,props),llm:!!run.llm,simulate:!!run.simulate,
      report:{answer:run.answer,trace:run.trace,status:run.status,receipt:run.order?.code||''}}
  }
  async function perform(fn:()=>unknown){
    lock(true);tell('')
    try{await fn()}catch(e){tell(e instanceof SyntaxError?'文件不是有效的 JSON 存档。':(e as Error).message)}finally{lock(false)}
  }
  return <div className="vault">
    <p className="muted">当前任务 · {labels[run.status]}　{run.id.slice(0,8)}</p>
    <p className="vQuestion">{run.question}</p>
    <div className="vRow"><input aria-label="存档名称" value={name} maxLength={48} onChange={e=>setName(e.target.value)}/>
      <button className="primary" disabled={working} onClick={()=>perform(()=>{add(snapshot());tell('已保存在此浏览器，可继续操作或导出到其他设备。')})}>保存进度</button></div>
    <div className="pair vRow">
      <button className="link" disabled={working} onClick={()=>perform(()=>download(snapshot()))}>导出当前进度</button>
      <button className="link" disabled={working} onClick={()=>input.current?.click()}>导入 JSON 存档</button>
      <input ref={input} type="file" hidden accept=".json,application/json" onChange={e=>{
        const file=e.target.files?.[0];e.target.value=''
        if(file)perform(async()=>{
          ensure(file.size<=65536);const entry=parse(await file.text(),props)
          if(entry.role!==run.role)throw Error("请先切换到"+(entry.role==='operator'?'受理员':'主管')+"演示身份再导入。")
          add(entry); tell("导入成功。请先核对内容，再点击读档。")
        })
      }}/>
    </div>
    {message&&<p role="status" className="vNotice">{message}</p>}
    <div className="vHeader"><h3>我的存档</h3><small>共 {saves.length} 份</small></div>
    {item?<><select value={selected} onChange={e=>{select(Number(e.target.value));tell('')}} aria-label="选择存档">
        {saves.map((s,i)=><option key={s.taskId+s.saved} value={i}>{s.name}　{new Date(s.saved).toLocaleString('zh-CN',{hour12:false})}</option>)}
      </select><article className="vPreview">
      <div className="pair"><span className="pill">保存时 · {labels[item.report.status]}</span><small>{item.report.receipt}</small></div>
      <p>{item.question}</p><p className="muted">{item.report.answer}</p>
      <details><summary>回看保存时的 {item.report.trace.length} 个步骤</summary>
        {item.report.trace.map((step,i)=><div className="vStep" key={i}><b>{step.name}</b>　<small>{step.ms} ms</small><div>{step.detail}</div></div>)}</details>
      </article>
      <div className="vRow"><button disabled={working} className="primary" onClick={()=>perform(()=>props.restore(item,'auto'))}>读档继续</button>
        <button disabled={working} className="plain" onClick={()=>perform(()=>props.restore(item,'replay'))}>重新推演</button>
        <button disabled={working} className="link push" onClick={()=>download(item)}>导出此档</button>
      </div></>:<p className="vNotice">还没有命名存档。保存后，可从这里继续等待确认的任务。</p>}
    <p className="vFoot">读档优先恢复原任务的最新状态。跨设备或重新推演时，只使用问题和条件重新计算，需再次确认才能建单。已创建的核查单不会被回滚。请勿使用真实个人信息。</p>
  </div>
}
let root:Root|undefined
Object.assign(window,{CivicVault:{
  mount:(el:HTMLElement,props:Props)=>{root?.unmount();root=createRoot(el);root.render(<Vault {...props}/>)},
  close:()=>{root?.unmount();root=undefined}
}})
