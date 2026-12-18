/** Browser-local data and retrieval layer. The online showcase uses sql.js (SQLite
 * compiled to JavaScript) plus a tiny lexical classifier. It does not call an LLM. */
type Row = Record<string, any>
type Vec = Map<string, number>
const SNAPSHOT = Date.UTC(2026, 11, 16)
const at = (offset: number) => new Date(SNAPSHOT + offset * 86400000).toISOString().slice(0, 10)
const round = (x:number, digits=4) => Number(x.toFixed(digits))
// Python's round(x, 1) uses ties-to-even. The exact half-tenths representable
// as binary floats are the odd quarter fractions, e.g. 56.25 -> 56.2.
const tenth = (x:number) => Math.abs(x*4)%2===1 ? Math.round(x*5)/5 : round(x,1)
const aliases: Record<string, RegExp> = {
  noise:/噪声|噪音|施工|工地|打桩|钻孔|浇筑|电钻|太吵/,
  trash:/垃圾|废弃物|清运|满溢|环卫|果皮箱|堆物|废品/,
  light:/路灯|街灯|照明|灯杆|熄灯|灯不亮|频闪|灯坏/,
  parking:/违停|乱停|车辆占道|停车|车堵|车挡|通道占用/,
  water:/积水|退水|排水|雨水口|内涝|水淹|下水道|水洼|淹水/,
  tree:/绿化|绿篱|树木|树冠|树枝|枝叶|行道树|修剪|树杈|草坪|树叶/,
}
const tags = (q:string) => Object.keys(aliases).filter(t=>aliases[t].test(q))
const review=/督办|复核|升级|内部|主管|催办|复查/
const proof=/拍照|拍摄|照片|材料|凭证|补充|录音|登记|采集|记录什么|记录哪些|缺少|定位|信息|必填|要素|灯杆号|车牌|需提供|证据|测量|水深/
const action=/派给|派往|转给|谁管|哪个组|哪一组|哪组|谁负责|反馈|响应|时限|多久|处理|处置|建议|派单|流转|生成|建单|草稿|几个小时|转哪|归谁|交给谁|哪个部门/
const metrics=/口径|环比|增长率|办结率|逾期|分母|统计窗口|上期|对比期|排名|排行|快照|受理日|统计范围|统计周期/
const outsideNoise=(q:string)=>/邻居|唱歌|广场舞|鸣笛|宠物|狗叫|KTV|酒吧|楼上|音响|生活噪/i.test(q)&&!/工地|施工|打桩|浇筑|钻孔/.test(q)

/** Each example is a prototype, not a retrieval document or evaluation label.
 * The classifier compares character 2- and 3-gram TF-IDF vectors. Require
 * both a minimum score and a gap over the next distinct topic. */
const prototypes:Record<string,string[]> = {
  noise:['夜里工地机器轰隆隆','凌晨挖掘机作业扰民','大半夜钻墙声音太响','建筑现场深夜敲打吵得睡不着'],
  trash:['路上扔了几个大袋子','成堆废物已经发臭了','臭烘烘一直没人收走','生活废物堆在清洁点','桶满到外面没人打扫'],
  light:['一排灯全灭了','天黑后马路上一片漆黑','晚上道路黑漆漆','人行道边的灯一闪一闪','好几盏灯忽明忽暗'],
  parking:['汽车堵住了出入口','轿车横在通道里','人行道上停了一辆车','车辆一直占着通道','马路边乱放车'],
  water:['暴雨过后道路被淹','路面被淹不能通行','大雨后水一直没退','窨井冒水堵了','马路漫水没过脚踝'],
  tree:['大树挡窗挡住阳光','枝条伸进窗户','绿植长得太高了','枝条折断掉落地面','树长到阳台了'],
}
const grams=(text:string,n=2):string[]=>{
  const terms:string[]=[]
  for(const s of text.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9]+/g)||[])
    for(let p=0;p<=s.length-n;p++)terms.push(s.slice(p,p+n))
  return terms
}
function counts(terms: string[]):Vec{
  const m:Vec=new Map()
  for(const t of terms)m.set(t,(m.get(t)||0)+1)
  return m
}
function train(){
  const rows=Object.entries(prototypes).flatMap(([topic,phrases])=>phrases.map(phrase=>({topic,phrase})))
  const features=(text:string)=>[...grams(text),...grams(text,3)]
  const df=counts(rows.flatMap(r=>[...new Set(features(r.phrase))]))
  function vectorize(text:string){
    const v=counts(features(text))
    let norm=0
    // Keep unknown features in the length penalty to avoid overconfident
    // predictions when a long unrelated message shares one short expression.
    for(const [t,tf] of v){
      const weight=(1+Math.log(tf))*(1+Math.log((1+rows.length)/(1+(df.get(t)||0))))
      v.set(t,weight);norm+=weight**2
    }
    for(const [k,vv] of v)v.set(k,vv/Math.sqrt(norm||1))
    return v
  }
  const index=rows.map(r=>({topic:r.topic,v:vectorize(r.phrase)}))
  return (q:string)=>{
    const input=vectorize(q)
    const scores:Record<string,number>={}
    for(const {topic,v} of index){
      let score=0,matches=0
      for(const [term,w] of v)if(input.has(term)){score+=w*input.get(term)!;matches++}
      scores[topic]=Math.max(scores[topic]||0,matches>=2?score:0)
    }
    const sorted=Object.entries(scores).sort((a,b)=>b[1]-a[1])
    const [key,top]=sorted[0],margin=top-sorted[1][1]
    return {key:top>=.15&&margin>=.05?key:'',confidence:round(top),margin:round(margin)}
  }
}

function bm25(query:string,docs:Row[]):number[]{
  const terms = [...new Set(grams(query))].sort()
  const fields = docs.map(d=>grams(d.section+'。'+d.text))
  const average = fields.reduce((n,r)=>n+r.length,0)/(fields.length||1)||1
  const df=counts(fields.flatMap(row=>[...new Set(row)]))
  return fields.map(tokens=>{
    const tf=counts(tokens),k=1.2*(.25+.75*tokens.length/average)
    return terms.reduce((score,t)=>{
      const f=tf.get(t)||0,n=df.get(t)||0
      return score+Math.log(1+(fields.length-n+.5)/(n+.5))*f*2.2/(f+k)
    },0)
  })
}
function parseInteger(raw:string):number{
  if(/^\d+$/.test(raw))return Number(raw)
  const digit=(c:string)=>'零一二三四五六七八九'.indexOf(c==='两'?'二':c)
  if(raw.length===1&&raw!=='十')return digit(raw)
  const m=raw.match(/^([一二三]?)十([一二三四五六七八九]?)$/)
  return m?(m[1]?digit(m[1]):1)*10+(m[2]?digit(m[2]):0):0
}
export function createEngine(data:any,db:any){
  const classify=train()
  const streets:string[]=data.streets
  const topics:Record<string,string>=data.topics
  const docs:Row[]=data.docs
  const engine='BM25 + 字符 TF-IDF 分类 + 规则重排'
  function execute(sql:string,params:any[]=[]):any[][]{
    return db.exec(sql,params)[0]?.values||[]
  }
  function stats(topic='',street='',days=7):any{
    if(topic&&!Object.hasOwn(topics,topic))throw Error('未知问题类别')
    if(street&&!streets.includes(street))throw Error('未知街道')
    if(!Number.isInteger(days)||days<1||days>30)throw Error('天数须为 1 至 30 的整数')
    const start=at(1-days),end=at(0),before=at(1-days*2)
    const values=[before,end]
    let filters='accepted_on BETWEEN ? AND ?'
    if(street){filters+=' AND street = ?';values.push(street)}
    if(topic){filters+=' AND topic = ?';values.push(topic)}
    const sql=[
      'WITH cohort AS (',
      '  SELECT accepted_on >= ? AS current_period, closed_on, due_on',
      '  FROM tickets WHERE '+filters,
      ')',
      'SELECT COUNT(*) FILTER (WHERE current_period) AS total,',
      '       COUNT(*) FILTER (WHERE NOT current_period) AS previous,',
      '       COUNT(closed_on) FILTER (WHERE current_period) AS closed,',
      '       COUNT(*) FILTER (WHERE current_period AND closed_on IS NULL',
      '                        AND due_on < ?) AS overdue',
      'FROM cohort'
    ].join('\n')
    const params=[start,...values,end]
    const [total,previous,closed,overdue]=execute(sql,params)[0]
    const [[size]]=execute('SELECT COUNT(*) FROM tickets')
    const daily=Object.fromEntries(execute('SELECT accepted_on, COUNT(*) FROM tickets WHERE '+filters+' GROUP BY accepted_on',values))
    const trend=Array.from({length:days},(_,i)=>({
      date:at(i+1-days),count:daily[at(i+1-days)]||0,previous:daily[at(i+1-2*days)]||0
    }))
    const labels:Record<string,string>=street?topics:Object.fromEntries(streets.map(s=>[s,s]))
    const ranks=Object.fromEntries(street?
      execute('SELECT topic, COUNT(*) FROM tickets WHERE accepted_on BETWEEN ? AND ? AND street = ? GROUP BY topic',[start,end,street]):
      execute('SELECT street, COUNT(*) FROM tickets WHERE '+filters+' GROUP BY street',[start,...values.slice(1)]))
    const ranking=Object.entries(labels).map(([key,name])=>({name,count:ranks[key]||0})).sort((a,b)=>b.count-a.count)
    return {total,previous,closed,overdue,change:previous?tenth(100*(total-previous)/previous):null,
      rate:total?tenth(100*closed/total):0,trend,ranking,start,end,sql,params,size}
  }

  function search(query:string,role:string,baseline=false,topic=''):any[]{
    const q=query.trim().slice(0,500)
    if(!['operator','supervisor'].includes(role))return []
    // Only already-effective documents are included in this demo's data.
    // These role filters simulate permissions. The browser is not a trust boundary.
    const visible=docs.filter(d=>(d.scope==='operator'||d.scope===role)&&(!topic||d.topic===topic)&&d.date<=at(0))
    if(!q)return visible.map(d=>({...d}))
    let kind=review.test(q)&&!/生成|草稿|建单|创建|派单|建议|派给/.test(q)?'escalation':
      proof.test(q)?'evidence':metrics.test(q)&&!action.test(q)?'metric':'route'
    if(kind==='escalation'&&role!=='supervisor')return []
    const scores=bm25(q,visible)
    const order=scores.map((score,i)=>({score,i})).filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,10)
    if(baseline)return order.map(({score,i})=>({...visible[i],score:round(score)}))
    if(outsideNoise(q))return []
    const labels=tags(q)
    if(!labels.length&&kind!=='metric'){
      const predicted=classify(q)
      if(predicted.key)labels.push(predicted.key)
    }
    if(topic&&topic!=='common'&&labels.length&&!labels.includes(topic))return []
    if(topic==='common')kind='metric'
    else if(topic&&kind==='metric')kind='route'
    if(!labels.length&&kind!=='metric'&&!(topic&&(action.test(q)||review.test(q)||proof.test(q)))&&Math.max(...scores)<5)return []
    if(kind==='metric'&&!metrics.test(q)&&!order.length)return []
    const active=topic?[topic]:labels
    const ranks=new Map(order.map(({i},j)=>[i,j+1]))
    const results:Row[]=[]
    for(let i=0;i<visible.length;i++){
      const d=visible[i],rank=ranks.get(i),match=active.includes(d.topic)
      if(!rank&&!match&&!(kind==='metric'&&d.kind==='metric'))continue
      if(active.length&&!match&&kind!=='metric'||kind==='metric'&&d.kind!=='metric')continue
      const rrf=rank?11/(10+rank):0
      const score=.36*rrf+.47*Number(d.kind===kind)+.07*Number(match)
      if(score>0)results.push({...d,score:round(score),bm25:round(scores[i]),cosine:null,rrf:round(rrf)})
    }
    return results.sort((a,b)=>b.score-a.score||(a.id<b.id?-1:a.id>b.id?1:0))
  }

  function infer(question:string,parent?:any):any{
    const old=parent||{},q=question.replace(/\s+/g,'')
    const labels=tags(q),locations=streets.filter(s=>q.includes(s.slice(0,2)))
    let issue=''
    if(labels.length>1||locations.length>1)issue='一次只分析一个主题和一条街道，请分开提问，或用“全市”汇总。'
    const global=/所有街道|各个街道|哪[个条些]街道|全部街道|各街道|全市|按街道|分街道|街道排名/.test(q)
    const street=locations[0]||(global?'':old.street||'')
    if(!locations.length&&/[\u4e00-\u9fff]{2}街道/.test(q)&&!global)issue='未找到该街道。可选江湾、青禾、星湖、长风或云栖街道。'
    const predicted=classify(q)
    const allTopics=/全部类型|所有类型|所有主题|全部诉件/.test(q)
    const topic=labels[0]||(allTopics?'':predicted.key||old.topic||'')
    const method=labels.length?'主题别名':predicted.key&&!allTopics?'字符 TF-IDF 余弦分类':topic?'沿用上轮主题':'范围校验'
    let days=old.days??7
    const m=q.match(/([0-9一二两三四五六七八九十]+)(天|周|日)/)
    if(m)days=parseInteger(m[1])*(m[2]==='周'?7:1)
    else if(/一个月|近一月|近1月/.test(q))days=30
    else if(q.includes('今天'))days=1
    if(!Number.isInteger(days)||days<1||days>30||/去年|上月|上个月|本月|本周|上周(?!期)|昨天|同比|季度|[0-9]月[0-9]|[0-9]{4}年/.test(q)){
      issue='快照截至 2026 年 12 月 16 日，只支持近 1 至 30 天与紧邻的等长上期对比。';days=7
    }
    const internal=review.test(q)
    const metric=/口径|公式|如何计算|怎么算|怎么定义|分母/.test(q)
    const evidence=proof.test(q)
    let create=/(拟|开|写|生成|创建|发起|起草|提交|派|建|出|下|转|给).{0,9}(核查单|工单|派单)|请派单|帮我派单|直接派单|请转派|^派单|^转派/.test(q)||!!old.pending
    if(/不要|不用|不必|别派|不派|无需|取消|只查|多少[张个件]?工单|几[张个件]工单/.test(q))create=false
    const guide=action.test(q)||/谁|负责|转派|几小时|流程|指引|规定|依据|怎么办|找哪|怎么派|归哪/.test(q)
    const count=!!m||/多少件|几个[诉案工]|几件|数量|多少起|趋势|多少单|增[加长]|环比|上期|统计|变化|办结|逾期|排名|比较|对比|升降|涨|下降|近期|最近|总量|有多少|多了|少了|数据|哪.*最多/.test(q)
    const stats=old.pending?!!old.stats:(count&&!metric)||!(guide||metric||evidence||internal||create)
    if(outsideNoise(q))issue='现有噪声指引只覆盖夜间施工，不能据此分派生活噪声。请补充施工线索或转人工核实。'
    if(/电梯|楼道|楼梯间|室内|客厅|卧室|走廊|地下车库/.test(q)&&/灯|照明|黑|光源|光线|不亮/.test(q)&&!/路灯|街灯|灯杆/.test(q))
      issue='指引只覆盖道路公共照明，楼内照明不适用。请先确认是否为道路设施，暂不转派。'
    if(/身份证|明细名单|手机号|联系方式|个人信息|联系电话|投诉人姓名|家庭住址/.test(q))
      issue='这里只提供合成数据的汇总统计，不能查询个人资料或联系人明细。'
    const explicit=!!(labels.length||predicted.key||locations.length||count||guide||create||internal||metric||evidence)
    if(!issue&&!topic&&!metric&&!create&&!evidence&&!internal&&!guide){
      const unknown=q.replace(/江湾|青禾|云栖|长风|星湖|所有|全部|全市|街道|各个|哪些|哪个|哪条|每个|最近|近期|近|过去|本期|前期|上期|环比|变化|对比|上一期|增长率|增长|增加|减少|办结率|已办结|办结|逾期|工单|诉件|投诉|案件|数量|受理|多少|排名|情况|统计|趋势|总量|件数|开了|查询|查一查|看看|我想知道|帮我|请|分析|截至|最多|最少|类型|总计|各类|改成|换成|[个问了较比有与中按都和共一二三四五六七八九十两天周日月几起张单件哪是的呢吗下各多小少总数看查分]|[^a-zA-Z\u4e00-\u9fff]/g,'')
      if(unknown||(!parent&&!/诉件|工单|投诉|办结|逾期|案件|全市|受理|排名|街道|各类/.test(q)))issue='未识别到支持的主题，不能用全量统计代替。请说明诉件类型。'
    }
    if(!issue&&!explicit&&!/诉件|工单|投诉|全市|各类|受理/.test(q))issue='请说明诉件类型或要查询的统计指标。'
    let pending=false
    if(!issue&&!topic&&(create||internal||evidence||guide)){
      issue='请补充诉件类型，例如路灯故障、夜间施工噪声或垃圾堆积。';pending=create
    }
    if(!issue&&create&&!street){issue='需要明确核查地点。请补充江湾、青禾、星湖、长风或云栖街道。';pending=true}
    return {topic,street,days,internal,metric,evidence,create,stats,guide:guide||create,issue,pending,explicit,
      method,classification:topics[topic]||'',confidence:predicted.confidence,margin:predicted.margin}
  }

  function evaluate():any{
    const t=performance.now()
    const cases=data.questions.map(([query,role,expected]:string[])=>{
      const result:Row={query,role,expected}
      for(const key of ['baseline','enhanced']){
        const ids=search(query,role,key==='baseline').slice(0,3).map(item=>item.id)
        result[key+'_ids']=ids
        result[key+'_rank']=ids.indexOf(expected)+1
      }
      return result
    })
    const summary=(key:string)=>{
      const ranks:number[]=cases.map((row:Row)=>row[key+'_rank'])
      return {mrr:round(ranks.reduce((a,r)=>a+(r?1/r:0),0)/(ranks.length||1),5),
        hit3:round(ranks.filter(Boolean).length/(ranks.length||1),5)}
    }
    return {total:cases.length,engine,cases,baseline:summary('baseline'),enhanced:summary('enhanced'),
      ms:round(performance.now()-t,1)}
  }
  return {stats,search,infer,evaluate}
}
