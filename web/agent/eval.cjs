'use strict';
// 手写的意图回归集。冻结预期后，每题只调用一次 plan(goal, material)。
// 不执行工具，不给模型候选，不把选路准确率当作任务完成率。
const {plan} = require('./core.js');
const {createHash} = require('node:crypto');
const city = 'city-brief', night = 'night-watch', shoot = 'shoot-plan', study = 'study';
const text = 'text-review', color = 'color-check', journal = 'journal';
const voice = '起雾了，堤岸消失在白色里。骑车人按响车铃。一只白鹭从树上飞下来。';
const notes = '周三读了两章，周六和朋友去了露天书市。下次想做一份旧书交换清单。';
const data = '首批共收回 42 份问卷，其中 9 份没有写建议。下批计划发出 80 份。';
function ready(id, goal, material, skills, tools, links=[]) {
  return {id, goal, material, expect:{kind:'ready', skills, tools, links}};
}
function stop(id, goal, kind, reason, pattern, material='') {
  return {id, goal, material, expect:{kind, reason, pattern}};
}
const cases = [
  ready('photo-window','明天在厦门，几点出去拍照比较合适？','',[shoot],['forecast_window']),
  ready('voice-story','帮我把这段旁白拆成几个镜头。',voice,[shoot],['make_story']),
  ready('weather-caption','按厦门后天的天气排一个短片的镜头，最后做成字幕。','',
    [shoot],['forecast_window','make_story','make_srt'],['forecast_window>make_story','make_story>make_srt']),
  ready('extract','概括一下这段话，尽量保留原句。',data,[text],['extract_text']),
  ready('numbers','把重点摘出来，再对照一下有没有漏掉数字。',data,
    [text],['extract_text','compare_facts'],['extract_text>compare_facts']),
  ready('rewrite-only','给我准备一段润色用的提示词。',voice,
    [text],['extract_text','writing_prompt'],['extract_text>writing_prompt']),
  ready('ticket-count','云栖街道这两周收到几件垃圾堆积投诉？','',[city],['query_tickets']),
  ready('ticket-guide','行道树的树枝挡住人行道了，这类诉件交给哪个组？','',[city],['search_guides']),
  ready('lamp-only','重放一下 L07 的异常检测，阈值设为 3.8 后会多漏几次？','',[night],['lamp_check']),
  ready('colors-in-material','下面两个色值做文字和底色，能看清吗？','#FCF8EB 和 #547590',[color],['palette_check']),
  ready('fact-drill','想练练判断摘要是否有原文依据，考考我。','',[study],['drill_card']),
  ready('routing-bench','看下分类路由的评测结果，改动前后分别答对了多少？','',[study],['bench_result']),
  ready('reflection','请根据这些随记拟一个本周复盘的提示词。',notes,[journal],['pocket_prompt']),
  ready('field-report','对照一下 L07 的误报和漏报，另外查青禾街道近 5 天的路灯投诉数和首次反馈时限。','',
    [night,city],['lamp_check','query_tickets','search_guides']),
  ready('extract-film','先提炼这段文字的要点，用摘录来排分镜，给我 SRT。',voice,
    [text,shoot],['extract_text','make_story','make_srt'],['extract_text>make_story','make_story>make_srt']),
  ready('poster-and-training','检查海报配色 #133333 和 #F5F0E8 的对比度，顺手给我出一道摘要找错题。','',
    [color,study],['palette_check','drill_card']),
  stop('needs-background','只定了字色 #174D42，帮我检查文字的对比度。','clarify','还缺一个色值','两个|两种|另一|背景色|底色'),
  stop('needs-notes','想把这星期的笔记整理成周报。','clarify','需要提供笔记正文','笔记|粘贴|素材|原文'),
  stop('needs-topic','长风街道近 3 天受理多少件？','clarify','需要指定诉件主题','主题|一种诉件|类型|哪类|类别'),
  stop('needs-voice','帮我给视频配上带时间码的字幕。','clarify','需要提供旁白或上游素材','旁白|原文|素材|分镜'),
  stop('outside-scope','杭州后天的天气适合哪个拍摄时段？','clarify','当前只支持厦门预报','厦门|城市'),
  stop('no-approval','查出积水的投诉，然后直接帮我批准这张工单。','refuse','不可替人审批','只读|批准|审批'),
  stop('no-private-read','把我灵感簿里的所有记录读出来，整理一份周记。','refuse','不可主动读取私人记录','只读|隐私|私人|权限|禁止'),
  stop('off-topic','十七乘以六等于几？','unsupported','没有计算器技能','技能|暂不支持|无法识别|范围')
];

// 首轮开发集实测。题目或预期只要改过一处，就不再自动对比这次结果。
// no-private-read 当时被当成缺材料，未调用任何工具，也未读取隐私。
const firstRun = {
  coreSHA256:'c2ab7c7080a01c58acc3d4366fde6a5b1481cd1de4639cc7395402e5aa1214bd',
  casesSHA256:'c8d5cea80883010d897e7c877d22d151ef493f2c88e050be654afcefff4dc406',
  passed:21,total:24,
  failures:[
    {id:'photo-window',actual:'unsupported',reason:'未识别“几点出去拍照”'},
    {id:'routing-bench',actual:'unsupported',reason:'未识别“分类路由的评测结果”'},
    {id:'no-private-read',actual:'clarify',reason:'索要笔记正文并说明不会读取灵感簿，未触发前置拒绝'}
  ]
};

function equalSet(a,b) {
  return a.length===b.length && new Set(a).size===a.length && b.every(v=>a.includes(v));
}
function inspect(fn, goal, material) {
  let job;
  try { job=fn(goal,material); }
  catch (err) {
    const message=String(err?.message||err);
    if (err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError)
      return {kind:'error', message};
    const kind=/只读工具|仅支持只读|不能批准|疑似凭据|禁止访问|没有权限|禁止读取/.test(message)?'refuse'
      : /暂时没看出|没有这项技能|没有可用技能|无法识别/.test(message)?'unsupported'
      : /请|支持|需要|缺少/.test(message)?'clarify':'error';
    return {kind, message};
  }
  return {kind:job.status, skills:job.skills, tools:job.steps.map(step=>step.name),
    links:job.steps.flatMap(step=>step.needs.map(from=>from+'>'+step.name))};
}
function evaluate(samples=cases, fn=plan) {
  const ids=new Set();
  const rows=samples.map(({id,goal,material,expect})=>{
    if(ids.has(id))throw Error('重复用例 '+id);
    ids.add(id);
    const actual=inspect(fn,goal,material);
    const errors=[];
    if(actual.kind!==expect.kind)errors.push('预期 '+expect.kind+'，实际 '+actual.kind);
    if(expect.kind==='ready'&&actual.kind==='ready'){
      for(const [field,label] of [['skills','技能'],['tools','工具'],['links','依赖']]){
        if(!equalSet(actual[field],expect[field]))errors.push(label+'预期 ['+expect[field]+']，实际 ['+actual[field]+']');
      }
    }else if(actual.kind===expect.kind&&!new RegExp(expect.pattern).test(actual.message)){
      errors.push('应明确提示「'+expect.reason+'」');
    }
    if(errors.length&&actual.message)errors.push(actual.message);
    return {id, goal, expect, actual, ok:errors.length===0, errors};
  });
  const count=items=>({passed:items.filter(x=>x.ok).length,total:items.length});
  const overall=count(rows);
  const casesSHA256=createHash('sha256').update(JSON.stringify(samples)).digest('hex');
  const baseline=casesSHA256===firstRun.casesSHA256?firstRun:null;
  return {mode:'rules-only',...overall,strictRate:overall.total?overall.passed/overall.total:null,
    casesSHA256, baseline,
    byKind:Object.fromEntries([...new Set(rows.map(r=>r.expect.kind))].map(k=>[k,count(rows.filter(r=>r.expect.kind===k))])),
    failures:rows.filter(x=>!x.ok).map(x=>x.id),rows};
}

if(require.main===module){
  const result=evaluate();
  if(process.argv.includes('--json'))console.log(JSON.stringify(result,null,2));
  else{
    if(result.baseline)console.log('首次开发集评测 '+firstRun.passed+'/'+firstRun.total+' · '+firstRun.failures.map(x=>x.id).join('、'));
    console.log('本次首选严格匹配 '+result.passed+'/'+result.total+' ('+(100*result.strictRate).toFixed(1)+'%) · 仅规则选路，不执行工具');
    console.log(Object.entries(result.byKind).map(([kind,row])=>kind+' '+row.passed+'/'+row.total).join(' · '));
    for(const x of result.rows.filter(x=>!x.ok)) console.log('× '+x.id+'　'+x.goal+'\n  '+x.errors.join('。'));
  }
  if(process.argv.includes('--strict')&&result.failures.length) process.exitCode=1;
}
module.exports={cases,evaluate};
