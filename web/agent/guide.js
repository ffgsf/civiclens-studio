'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const text='海面上亮起第一盏灯。小船载着两封信靠岸。';
 const demos=[['帮我用旁白排分镜',text],['把这段旁白转成 SRT 字幕',text],['把这段旁白转成 SRT 字幕',''],[DeskCatalog['shoot-plan'].example,''],['先提取原文重点再生成分镜和字幕',text],['请帮我批准这张工单','']];
 function show(){
  const [goal,material]=demos[Number($('lesson').value)];
  $('question').textContent=goal+'　／　'+(material?'附有旁白“'+material+'”':'没有附加素材');
  try{
   const job=DeskCore.plan(goal,material);
   $('demo').textContent=job.steps.map((s,i)=>(i+1)+'　'+DeskCore.names[s.name]+'　'+s.name+(s.needs.length?'　←　'+s.needs.join(' + '):'')).join('\n');
   $('rule').textContent=job.skills.map(k=>DeskCatalog[k].title+' · '+k+'\n'+DeskCatalog[k].rule+'\n'+Object.keys(DeskCatalog[k].tools).join('、')).join('\n\n');
  }catch(e){$('demo').textContent='停止　'+e.message;$('rule').textContent='没有执行任何工具。'}
 }
 $('lesson').onchange=show;show();
})();
