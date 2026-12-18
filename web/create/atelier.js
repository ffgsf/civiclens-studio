'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 $('original').textContent=HarborBrief.original;
 $('subject').value=HarborBrief.theme;
 function refresh(){
  const draft=HarborBrief.brief($('subject').value,$('aspect').value,$('move').value,$('style').value);
  $('still').textContent=draft.image;$('motion').textContent=draft.video;$('msg').textContent='';
 }
 for(const id of ['subject','aspect','move','style'])$(id).oninput=refresh;
 refresh();
 for(const b of document.querySelectorAll('[data-copy]'))b.onclick=async()=>{
  const p=$(b.dataset.copy);
  try{await navigator.clipboard.writeText(p.textContent);b.textContent='已复制';setTimeout(()=>{b.textContent='复制提示词'},1800)}
  catch{const range=document.createRange();range.selectNodeContents(p);getSelection().removeAllRanges();getSelection().addRange(range);b.textContent='已选中，请手动复制'}
 };
 const video=document.querySelector('video');
 for(const b of document.querySelectorAll('[data-time]'))b.onclick=()=>{
  video.pause();video.currentTime=Number(b.dataset.time);
 };
})();
