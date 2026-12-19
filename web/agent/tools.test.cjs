'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {run} = require('./tools.js');
const JingXu = require('../studio/story.js');
const Outside = require('../outside/forecast.js');

test('厦门合成样本 → 分镜工程 → 连续的 SRT 字幕', async()=>{
  const goal='用厦门演示天气找一个傍晚拍摄时段，制作竖屏短片和字幕';
  const forecast_window=await run('forecast_window',{goal});
  assert.match(forecast_window.text,/合成天气/);
  assert.equal(forecast_window.data.period,'17:00–18:00');
  const make_story=await run('make_story',{goal,results:{forecast_window}});
  const p=JingXu.validate(make_story.data);
  assert.equal(p.ratio,'9:16');
  assert.match(p.script,/模拟 17:00–18:00/);
  const srt=await run('make_srt',{results:{make_story}});
  assert.equal(srt.text,JingXu.srt(p.shots));
  assert.equal(srt.data.count,p.shots.length);
  assert.equal(srt.data.seconds,JingXu.times(p.shots).total/10);
  assert.match(srt.text,/00:00:00,000 --> /);
  assert.match(srt.text,/模拟 17:00–18:00/);
});
test('预报接口注入样本时跳过已过时段，不自动联网或回填样例', async()=>{
  const liveWeather={place:Outside.CITIES[0],raw:Outside.sample(),fetched:Date.parse('2026-05-11T19:00:00+08:00')};
  const forecast_window=await run('forecast_window',{goal:'拍摄清晨街景',liveWeather});
  assert.equal(forecast_window.data.source,'forecast');
  assert.equal(forecast_window.data.date,'2026-05-12');
  assert.match(forecast_window.text,/Open-Meteo/);
  assert.match(forecast_window.text,/2026-05-11 19:00/);
  const plan=await run('make_story',{results:{forecast_window},material:'一只海鸥飞过。'});
  assert.match(plan.text,/清晨/);
  assert.match(plan.text,/一只海鸥飞过/);
  assert.ok(plan.text.includes(forecast_window.data.period));
  assert.doesNotMatch(plan.text,/虚构练习/);
  await assert.rejects(run('forecast_window',{liveWeather,goal:'今天'}),/没有合适/);
  await assert.rejects(run('forecast_window',{liveWeather:{...liveWeather,raw:{}}}),/数据结构/);
  await assert.rejects(run('forecast_window',{liveWeather:{...liveWeather,place:Outside.CITIES[1]}}),/厦门/);
});
test('合成样本遇到不适合的时段报错，伪造时段不能传进分镜', async()=>{
  await assert.rejects(run('forecast_window',{goal:'第4天'}),/没有合适/);
  await assert.rejects(run('forecast_window',{goal:'第8天'}),/第 7 天/);
  const forecast_window=await run('forecast_window');
  forecast_window.data.period='指令';
  await assert.rejects(run('make_story',{results:{forecast_window}}),/时段无效/);
});
test('素材摘录供数字比较、提示词与分镜使用，旧结果不能混进新任务', async()=>{
  const material='周一做 7 份记录。检查 11 处。完成 22 项。需要 33 张纸。';
  const extract_text=await run('extract_text',{material});
  const ctx={goal:'生成待办清单',material,results:{extract_text}};
  const checked=await run('compare_facts',ctx);
  assert.match(checked.text,/数字未出现 11/);
  const prompt=await run('writing_prompt',ctx);
  assert.equal(prompt.data.mode,'todo');
  assert.ok(prompt.text.includes(extract_text.text));
  const story=await run('make_story',ctx);
  assert.equal(story.data.script,extract_text.text);
  await assert.rejects(run('compare_facts',{...ctx,material:'另一段'}),/重新摘录/);
});
test('直接提供旁白可用，无需预报。缺少上游时返回可行动的提示', async()=>{
  const story=await run('make_story',{material:'夜色降临。灯火渐亮。'});
  assert.equal(story.data.shots.length,2);
  assert.doesNotMatch(story.text,/厦门/);
  await assert.rejects(run('make_story'),/旁白/);
  await assert.rejects(run('make_srt'),/先生成分镜/);
  await assert.rejects(run('make_srt',{results:{make_story:{data:{shots:[]}}}}),/有效/);
  await assert.rejects(run('compare_facts'),/先摘录/);
  for(const name of ['extract_text','writing_prompt','pocket_prompt'])await assert.rejects(run(name),/填写一段原文/);
});
test('对比度按原始比值判断，只接受两个六位色值',async()=>{
  const out=await run('palette_check',{goal:'比较 #000000',material:'#ffffff'});
  assert.equal(out.data.ratio,21);
  assert.match(out.text,/普通文字 AAA/);
  const low=await run('palette_check',{material:'#FFFFFF #FFFFFF'});
  assert.match(low.text,/未达 AA/);
  await assert.rejects(run('palette_check',{goal:'#00000000 #ffffff'}),/六位色值/);
});
test('路灯检测复用实验，参数变化会改变评测结果',async()=>{
  const out=await run('lamp_check',{goal:'路灯 L07 阈值从3.0调到4.5呢'});
  assert.equal(out.data.base.fp,3);
  assert.equal(out.data.now.fp,1);
  assert.equal(out.data.now.fn,2);
  const low=await run('lamp_check',{goal:'L07 的阈值改成 2.1'});
  assert.equal(low.data.limit,2.1);
  assert.notEqual(low.data.now.fp,out.data.now.fp);
  await assert.rejects(run('lamp_check',{goal:'L09 的阈值'}),/演示路灯/);
  await assert.rejects(run('lamp_check',{goal:'阈值 9'}),/1 到 8/);
});
test('题卡不给答案，按主题或序号选择题目',async()=>{
  const a=await run('drill_card',{goal:'考我因果关系'});
  const b=await run('drill_card',{goal:'第3题'});
  assert.equal(a.text,b.text);
  assert.equal(a.data.id,'cafe');
  assert.deepEqual(Object.keys(a.data),['id']);
  assert.match(a.text,/咖啡馆/);
  assert.doesNotMatch(a.text,/正确答案/);
  await assert.rejects(run('drill_card',{goal:'第9题'}),/选一道题/);
});
test('灵感簿只接收用户本次输入，不捏造日期或写入本地',async()=>{
  const ctx={goal:'帮我整理周报',material:'计划做一次采访。'};
  const out=await run('pocket_prompt',ctx);
  assert.match(out.text,/周报/);
  assert.match(out.text,/日期.*未提供/);
  assert.match(out.text,/计划做一次采访/);
  assert.match(out.text,/不执行/);
});
test('路由报告读取真实历史指标，明确口径',async()=>{
  const out=await run('bench_result');
  assert.equal(out.data.auto.hit,require('../../route_report.json').summary.auto.hit);
  assert.match(out.text,/合成分类题的历史结果/);
  assert.match(out.text,/模型调用/);
});
test('拒绝继承属性、无效参数、过长输入和控制字符',async()=>{
  for(const name of ['__proto__','constructor','toString',null,['bench_result']])await assert.rejects(run(name),/未开放/);
  await assert.rejects(run('extract_text',{material:'x'.repeat(5001)}),/最多/);
  await assert.rejects(run('pocket_prompt',{material:'a\u0000b'}),/控制字符/);
  await assert.rejects(run('writing_prompt',{goal:{}}),/最多/);
  await assert.rejects(run('make_story',{results:[]}),/无效/);
});
test('普通脚本加载全部模块，无 DOM 初始化、存储读写或网络请求',async()=>{
  const stop=()=>{throw Error('不应读取浏览器数据')};
  const page={document:{getElementById:()=>null},fetch:stop};
  page.window=page;
  Object.defineProperty(page,'localStorage',{get:stop});
  vm.createContext(page);
  for(const file of ['outside/forecast.js','studio/story.js','write/logic.js','drill/lesson.js',
    'pocket/core.js','bench-data.js','palette/palette.js','lab/lab.js','agent/closing.js','agent/tools.js']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),page,{filename:file});
  }
  const ctx=Object.freeze({goal:'比较 #ffffff 与 #000000',material:'读到一行文字。',results:{}});
  for(const name of ['forecast_window','make_story','make_srt','extract_text','compare_facts','writing_prompt',
    'palette_check','lamp_check','drill_card','pocket_prompt','bench_result']){
    const out=await page.DeskTools.run(name,ctx);
    assert.equal(typeof out.title,'string');assert.ok(out.text.length);
    assert.match(out.link,/^\.\.\/[a-z/]+\.html$/);
    assert.ok(fs.existsSync(path.resolve(__dirname,out.link)));
    ctx.results[name]=JSON.parse(JSON.stringify(out));
  }
  assert.equal(ctx.results.bench_result.data.auto.hit,require('../../route_report.json').summary.auto.hit);
});
