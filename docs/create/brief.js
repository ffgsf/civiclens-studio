'use strict';
const HarborBrief=(()=>{
 const original="横版 16:9，无文字原创绘本插画《灯塔邮差》。傍晚的海湾，远处左侧有层层青绿岛屿和落到地平线的杏橘色太阳，右侧三分之一处一座红色小圆顶、象牙白砖石的灯塔立在深蓝绿色岩岛，暖光越过海面。在左下方近景，一艘非常可爱的姜黄色小邮船向右驶来，船舱里有几封绑着红绳的奶白信封，尾部拖出短而弯的白色泡沫波纹。两只海鸥，几颗刚亮的星星。海浪层叠清晰，深孔雀蓝、青绿色与橘黄色对照。手工丝网印刷质感，层叠剪纸的圆润几何轮廓，少量彩铅纹理，色块简练，远近光影分明，安静、克制，像独立插画师给文学杂志做的整页封面。四边满版，无边框，无人物，无水印、签名、字母或排版。";
 const theme='黄昏海湾里，一艘装着信件的姜黄色小船驶向右侧红顶白灯塔';
 function brief(subject=theme,aspect='16:9',motion='固定机位',style='手工丝网印刷、层叠剪纸'){
  const story=String(subject).trim().slice(0,240)||theme;
  const image=[aspect+' 插画。'+story+'。','前景有明确的视觉焦点，中景为动作留出空间，远景降低对比度。',
   style+'，深青色阴影与杏橙色边缘光。轮廓清楚，背景安静。不要文字、水印或边框。'].join('');
  const actions=story===theme?['黄船从左下方随海浪起伏，远处的灯塔保持熄灯。','小船靠近右侧岩岛，船尾留下弯曲的白色水纹。','一封信飞向灯塔，窗口亮起，光束缓缓扫过海面。']:
  ['先交代主体位置和周围环境。','主体完成一次清楚、连续的动作，背景保持稳定。','动作自然结束，停留一秒展示结果。'];
  const video=[aspect+'，12 秒，'+motion+'。'+story+'。'+style+'。保持主体外形、色彩与运动方向一致。',...actions.map((s,i)=>(i*4)+'–'+(i*4+4)+' 秒　'+s),'无字幕，无文字叠加。按画面中的运动设计环境音。'].join('\n');
  return {image,video};
 }
 function run(name,ctx){
  const g=ctx.goal,subject=ctx.material||g.match(/(?:主题是|主题为|主题[：:])([^。]{1,180})/)?.[1]||theme;
  const draft=brief(subject,/竖屏|9[:：]16/.test(g)?'9:16':'16:9',/推进/.test(g)?'缓慢推进':'固定机位');
  if(name==='image_brief')return {title:'插画提示词 · 本地草稿',text:draft.image};
  if(name==='video_brief')return {title:'视频提示词 · 12 秒分段草稿',text:draft.video};
  if(g.includes('吊车'))return {title:'码头吊车 · 装船挑战',text:'移动吊车，先减速，再观察绳子的摆向。货箱松开后仍会沿原方向飞一段，提前松手试试。练习时只改变一个参数，再比较落点。',data:{crane:true}};
  const signal=g.includes('信号');
  return {title:signal?'灯塔信号 · 记忆挑战':'灯塔邮差 · 接信挑战',text:signal?'观察灯光的顺序，再依次按下对应按钮。先记两个图标，逐轮延长。':'用左右键或屏幕按钮切换航道，在 60 秒内接信，避开礁石。先看离船最近的物件，保住连收奖励。',data:{signal}};
 }
 return {original,theme,brief,run};
})();
if(typeof module!=='undefined')module.exports=HarborBrief;
