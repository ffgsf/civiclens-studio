'use strict';
// The same pure functions power the original workspaces and this read-only adapter.
// The caller supplies only the current goal, current material and this run's results.
(function(root) {
  const node = typeof module !== 'undefined' && module.exports;
  const weather = node ? require('../outside/forecast.js') : root.Outside;
  const story = node ? require('../studio/story.js') : root.JingXu;
  const writing = node ? require('../write/logic.js') : Writing;
  const pocket = node ? require('../pocket/core.js') : PocketBook;
  const drill = node ? require('../drill/lesson.js') : Drill;
  const palette = node ? require('../palette/palette.js') : root.PaletteMath;
  const lamp = node ? require('../lab/lab.js') : root.LampMath;
  const closing = node ? require('./closing.js') : root.ShopClose;
  const report = node ? require('../../route_report.json') : root.CIVIC_RUNS?.report;
  const baseline = node ? require('../../route_baseline.json') : root.CIVIC_RUNS?.baseline;

  function check(condition, message) {
    if (!condition) throw Error(message);
  }
  function field(value, max, label) {
    if (value === undefined) return '';
    check(typeof value === 'string' && value.length <= max, label+'最多 '+max+' 个字符。');
    check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), '请删除'+label+'中的控制字符。');
    return value.trim();
  }
  function source(ctx) {
    check(ctx.material, '请在素材栏填写一段原文。');
    return ctx.material;
  }
  function previous(ctx, name) {
    return Object.hasOwn(ctx.results, name) ? ctx.results[name] : undefined;
  }
  function excerpt(ctx) {
    const result = previous(ctx, 'extract_text');
    if (!result) return '';
    const text = field(result.text, 5100, '摘录');
    check(text && text === writing.extract(source(ctx)), '原文或摘录已改变，请重新摘录。');
    return text;
  }
  function output(title, text, page, data) {
    return {title, text, link:'../'+page, ...(data ? {data} : {})};
  }

  function forecast({goal,liveWeather}) {
    const live = liveWeather!==undefined && liveWeather!==null;
    if (live) check(liveWeather.place?.name==='厦门','本工具仅接受厦门预报。');
    const feed = weather.normalize(live ? liveWeather.raw : weather.sample());
    const stamp = live ? (liveWeather.fetched??Date.now()) : null;
    if(live)check(Number.isSafeInteger(stamp)&&stamp>=946684800000&&stamp<=4102444800000,'缺少有效的预报查询时间。');
    const now = live ? weather.localStamp(stamp,feed.offset) : '';
    const explicit = goal.match(/第\s*(\d+)\s*天/);
    const index = explicit ? Number(explicit[1]) - 1
      : goal.includes('后天') ? 2 : /明天|明早|明晚/.test(goal) ? 1 : /今天|今早|今晚/.test(goal) ? 0 : null;
    const pref = /傍晚|下午|黄昏|日落|夕阳|晚霞|今晚|明晚/.test(goal) ? 'pm'
      : /上午|清晨|早上|日出|晨光|今早|明早/.test(goal) ? 'am' : 'any';
    check(index===null||feed.days[index], '厦门天气支持第 1 至第 7 天。');
    const days = index===null ? feed.days : [feed.days[index]];
    const pick = days.map(day=>({day,slot:weather.suggest(day,pref,now).photo})).find(p=>p.slot);
    check(pick, '厦门'+(live?'预报':'合成天气')+'在所选日期没有合适的室外拍摄时段。可换一天或直接输入室内旁白。');
    const {day,slot}=pick;
    const text = [
      live ? '厦门 · '+day.date+' 预报，查询于 '+now+'（'+weather.offsetName(feed.offset)+'），预报会变化。'
        : '厦门 · 合成天气 · '+day.date+'，仅用于练习。实际拍摄前请查阅当日预报。',
      '拍摄时段 '+weather.describe(slot)+'，云量 '+weather.value(slot.cloud,'%')+'。',
      '依据日出 '+weather.clock(day.rise)+' 和日落 '+weather.clock(day.set)+' 筛选白天整点时段，优先光线柔和、降雨概率较低的时段。'
    ].join('\n')+(live?'\n'+weather.ATTRIBUTION:'');
    return output('出门手帐 · 拍摄时段',text,'outside/index.html',
      {source:live?'forecast':'demo',date:day.date,period:weather.period(slot.hour),hour:slot.hour});
  }

  function makeStory(ctx) {
    const pick = previous(ctx,'forecast_window');
    let script = excerpt(ctx) || ctx.material;
    if (pick) {
      const slot = pick.data;
      check(['demo','forecast'].includes(slot?.source) && Number.isInteger(slot.hour) && slot.hour>=5 && slot.hour<=20
        && slot.period===weather.period(slot.hour) && typeof slot.date==='string' && /^\d{4}-\d\d-\d\d$/.test(slot.date),
        '拍摄时段无效，请重新筛选。');
      const when = slot.hour<9?'清晨':slot.hour<12?'上午':slot.hour<16?'下午':'傍晚';
      const first = '厦门，'+when+'。'+(slot.source==='demo'?'模拟':'拟拍')+' '+slot.period+'。';
      script = first+'\n'+(script || '海风吹过沿岸的步道。\n镜头移近，一辆单车停在栏杆旁。\n远处的海面，留下一点碎光。');
    }
    check(script, '请提供一段旁白，或先选择厦门合成天气的拍摄时段。');
    check(script.length<=5000, '旁白过长，请分两次制作分镜。');
    const p = {
      format:'JingXu/1',title:pick?'厦门 · '+pick.data.date+(pick.data.source==='demo'?' · 虚构练习':' · 拍摄计划'):'旁白分镜',
      ratio:/竖屏|9[:：]16/.test(ctx.goal)?'9:16':/方形|1[:：]1/.test(ctx.goal)?'1:1':'16:9',
      style:/产品/.test(ctx.goal)?'产品短片':/科普|知识/.test(ctx.goal)?'知识讲解'
        :/随记|日常/.test(ctx.goal)||pick?.data?.hour>=12?'生活随记':'城市纪实',
      speed:4,script
    };
    const project = story.validate({...p,shots:story.make(p)});
    const {spans,total} = story.times(project.shots);
    const head = [p.title,p.style,p.ratio,project.shots.length+' 镜',(total/10).toFixed(1)+' 秒'].join(' · ');
    const lines = project.shots.map((s,i)=>
      (i+1)+'　'+story.clock(spans[i].start)+'–'+story.clock(spans[i].end)+'　'+s.type+'　'+s.text);
    return output('镜序 · 分镜草稿',[head,...lines].join('\n'),'studio/index.html',project);
  }

  function makeSrt(ctx) {
    const project = previous(ctx,'make_story')?.data;
    check(project, '请先生成分镜，再生成 SRT 字幕。');
    const shots = story.validate(project).shots;
    check(shots.every(s=>s.text.length<=128&&!/[\u0000-\u001f]/.test(s.text)),'分镜文字无效，请重新生成。');
    return output('镜序 · SRT 字幕', story.srt(shots),'studio/index.html',
      {count:shots.length,seconds:story.times(shots).total/10});
  }

  function extract(ctx) {
    const text = writing.extract(source(ctx));
    check(text, '未找到可摘录的文字，请补充原文。');
    return output('写作台 · 关键原句',text,'write/index.html');
  }

  function compare(ctx) {
    const text = excerpt(ctx);
    check(text, '请先摘录原句，再核对数字。');
    const result = writing.stats(source(ctx),text);
    const note = '这里只比对数字集合。请另行核对单位、分母和时间范围。';
    return output('写作台 · 数字核对',result+'\n'+note,'write/index.html');
  }

  function writingPrompt(ctx) {
    const mode = [
      [/清单|待办/,'todo'],[/润色|改写/,'rewrite'],[/翻译|英译|译成/,'translate'],
      [/自测|出题/,'quiz'],[/面试/,'interview'],[/分镜|短片/,'storyboard'],[/绘图|图片|图像|画图/,'imageprompt']
    ].find(([trigger])=>trigger.test(ctx.goal))?.[1] || 'summary';
    const text = writing.prompt(mode, excerpt(ctx)||source(ctx));
    return output('写作台 · '+writing.tasks[mode][0]+'提示词（未发送给模型）',text,'write/index.html',{mode});
  }

  function colours({goal,material}) {
    const codes = (goal+'\n'+material).match(/#[\da-f]{6}(?![a-z0-9_])/gi);
    check(codes?.length===2, '请提供两个六位色值，例如 #123F34 和 #FBFAF6。');
    const [a,b] = codes.map(c=>c.toUpperCase());
    const ratio = palette.ratio(a,b);
    const text = a+'（'+palette.name(a)+'）与 '+b+'（'+palette.name(b)+'）\n'
      +'文字对比度 '+ratio.toFixed(2)+' : 1　'+palette.grade(ratio)+'\n按未舍入值判定。实际可读性还需在目标字号与设备上检查。';
    return output('拾色 · 文字对比度',text,'palette/index.html',{a,b,ratio});
  }

  function lampCheck({goal}) {
    const device = goal.match(/L\d+/i)?.[0].toUpperCase() || 'L07';
    check(lamp.devices.includes(device), '请选用演示路灯 '+lamp.devices.join('、')+'。');
    const threshold = goal.match(/(?:阈值|调到|改成|设为|调至|提高到|降低到)\s*(?:为|到|是|改成|调到|设为|从.*?到)?\s*[：:=]?\s*(-?\d+(?:\.\d+)?)/);
    const limit = Number(threshold?.[1] || 4.5);
    check(limit>=1 && limit<=8 && Number.isInteger(limit*10),'阈值应为 1 到 8，最多一位小数。');
    const rows = lamp.detect(lamp.samples(device,'mixed'));
    const base = lamp.evaluate(rows,3), now = lamp.evaluate(rows,limit);
    const text = [
      device+' · 合成混合故障 · '+rows.length+' 个采样点 · 阈值 3.0 → '+limit.toFixed(1),
      '误报 '+base.fp+' → '+now.fp+' 点　漏报 '+base.fn+' → '+now.fn+' 点',
      '精确率 '+base.precision+' → '+now.precision+'　召回率 '+base.recall+' → '+now.recall,
      '按分钟采样，连续几个异常读数可能属于同一次故障。'
    ].join('\n');
    return output('夜巡 · 阈值实验',text,'lab/index.html',{device,limit,base,now});
  }

  function card({goal}) {
    const n = goal.match(/第\s*(\d+)\s*题/);
    const c = n ? drill.cases[Number(n[1])-1]
      : drill.cases.find(item=>goal.includes(item.tag)||goal.includes(item.title))||drill.cases[0];
    check(c, '请在 1 至 '+drill.cases.length+' 中选一道题。');
    const text = ['虚构原文　'+c.source,'A　'+c.a,'B　'+c.b,'哪一版有原文依据？请先找出能支持它的一句原话。'].join('\n');
    return output('回答找错 · 第 '+(drill.cases.indexOf(c)+1)+' 题',text,'drill/index.html',{id:c.id});
  }

  function pocketPrompt(ctx) {
    const weekly = /周报|周记|一周|本周|周总结/.test(ctx.goal);
    const notes = [{text:source(ctx),day:'未提供，以正文为准',tags:[]}];
    return output('灵感簿 · '+(weekly?'周报':'手记')+'提示词（未发送给模型）',pocket.writing(notes,weekly,false),'pocket/index.html');
  }

  function bench() {
    check(report?.rows?.length && baseline?.rows?.length, '缺少内置路由评测，请打开实验报告。');
    const labels = {rule:'仅规则',qwen:'模型优先',auto:'按需调用'};
    const lines = [report.day+' · '+report.rows.length+' 条合成分类题的历史结果，未在本次重新推理。仅评估分类，不代表整个任务的成功率。'];
    const metrics = {};
    for (const [key,label] of Object.entries(labels)) {
      const {hit,model_calls,p95} = report.summary[key];
      metrics[key]={hit,model_calls,p95};
      lines.push(label+'　命中 '+hit+'/'+report.rows.length+'　模型调用 '+model_calls+' 次　P95 '+p95+' ms');
    }
    const fixed = baseline.rows.find(old=>!old.qwen.ok&&report.rows.some(r=>r.query===old.query&&r.qwen.ok));
    if (fixed) lines.push('修正示例　'+fixed.query+'　原判'+(report.topics[fixed.qwen.pred]||'范围外')
      +'，复测为'+(report.topics[fixed.expected]||'范围外')+'。');
    return output('分类实验 · 路由对照',lines.join('\n'),'bench.html',metrics);
  }

  const handlers = {
    shop_check:closing.verify, shop_report:closing.report,
    forecast_window:forecast, make_story:makeStory, make_srt:makeSrt,
    extract_text:extract, compare_facts:compare, writing_prompt:writingPrompt,
    palette_check:colours, lamp_check:lampCheck, drill_card:card,
    pocket_prompt:pocketPrompt, bench_result:bench
  };
  async function run(name, ctx={}) {
    check(typeof name==='string' && Object.hasOwn(handlers,name), '工具未开放。');
    check(ctx && typeof ctx==='object' && !Array.isArray(ctx), '任务参数无效。');
    const goal=field(ctx.goal,1200,'任务'), material=field(ctx.material,5000,'素材');
    const results=ctx.results??{};
    check(typeof results==='object'&&!Array.isArray(results),'上一步结果无效。');
    const value = handlers[name]({goal,material,results,liveWeather:ctx.liveWeather});
    check(value.text.length<=18000, '结果太长，请将素材分段处理。');
    return value;
  }
  const api = Object.freeze({run});
  if (node) module.exports=api;
  else root.DeskTools=api;
})(globalThis);
