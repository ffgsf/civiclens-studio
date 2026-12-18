'use strict';
(()=>{
 const M=HarborMemory,$=id=>document.getElementById(id);
 const pads=Array.from(document.querySelectorAll('[data-pad]')),names=pads.map(b=>b.querySelector('span').textContent);
 const record='civiclens.signal.best.v1';
 const storageError=()=>{$('persistence').textContent='浏览器无法保存记录，本次最高轮数仅在当前页面有效。'};
 let best=0;
 try{best=Number(localStorage.getItem(record))}catch{storageError()}
 const s=M.fresh(best);
 let playing=false,audio=null,bell=null,timer,feedback;
 function mute(){
   playing=false;
   if(bell){try{bell.stop()}catch{}}
   $('sound').textContent='音效关';$('sound').setAttribute('aria-pressed','false');
 }
 $('sound').onclick=async()=>{
   if(playing)return mute();
   try{
     const AudioType=window.AudioContext||window.webkitAudioContext;
     audio=audio||new AudioType();
     if(audio.state==='suspended')await audio.resume();
     playing=true;$('sound').textContent='音效开';$('sound').setAttribute('aria-pressed','true');
   }catch{mute();$('sound').textContent='请看图案';$('sound').disabled=true}
 };
 function tone(key){
   if(!playing||audio.state!=='running')return;
   try{
     if(bell)bell.stop();
     const t=audio.currentTime,gain=audio.createGain();bell=audio.createOscillator();
     bell.frequency.value=[392,493.88,587.33,783.99][key];
     gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.065,t+.03);
     gain.gain.exponentialRampToValueAtTime(.0001,t+.38);
     bell.connect(gain);gain.connect(audio.destination);bell.start(t);bell.stop(t+.41);
   }catch{mute()}
 }
 function lights(key){
   pads.forEach((b,i)=>b.classList.toggle('lit',i===key));
 }
 function progress(n,style){
   $('track').replaceChildren();
   for(let i=0;i<(s.seq.length||2);i++){
     const dot=document.createElement('i');if(i<n)dot.className=style;$('track').append(dot);
   }
   $('track').setAttribute('aria-label','本轮进度 '+n+' / '+(s.seq.length||2));
 }
 function message(phase,title,help){
   $('phase').textContent=phase;$('signal').textContent=title;$('help').textContent=help;
 }
 function render(){
   const n=s.seq.length,p=s.phase;
   $('best').textContent=s.best+' 轮';$('round').textContent=Math.max(1,n-1);
   pads.forEach(btn=>btn.disabled=p!=='input');
   $('again').disabled=p!=='input';
   $('go').disabled=['show','input'].includes(p);
   $('go').textContent=({idle:'开始收信　→',show:'正在发信',input:'请按图案',pass:'下一轮　→',lost:'重新开始',win:'再玩一次',paused:'重播本轮'})[p];
   progress(s.cursor,'matched');
   if(p==='show')message('灯塔发信','准备观察','本轮共 '+n+' 个图案，先看完再回答。');
   if(p==='input')message('轮到你了','已回应 '+s.cursor+' / '+n,'按原顺序点亮图案。重播会从本轮第一步重新开始。');
   if(p==='pass')message('信号吻合','第 '+(n-1)+' 轮通过','下一轮会保留刚才的顺序，再多一个信号。');
   if(p==='lost')message('信号中断','已通过 '+(n-2)+' 轮','第 '+(s.cursor+1)+' 个信号应是「'+names[s.seq[s.cursor]]+'」，完整顺序为 '+s.seq.map(i=>i+1).join(' · ')+'。');
   if(p==='win')message('灯塔回信','全部 12 轮通过','最后一轮有 13 个信号。海湾记住了你的航线。');
   if(p==='paused')message('已暂停','等你回来','点下方重播本轮，信号会从头开始。');
 }
 function play(){
   clearTimeout(timer);clearTimeout(feedback);lights(null);render();
   function emit(i){
     if(s.phase!=='show')return;
     if(i===s.seq.length){M.listen(s);render();return}
     const k=s.seq[i];
     lights(k);tone(k);progress(i+1,'seen');
     message('灯塔发信 · '+(i+1)+' / '+s.seq.length,names[k],'信号 '+(k+1)+'　请记住顺序。');
     timer=setTimeout(()=>{
       lights(null);
       timer=setTimeout(()=>emit(i+1),360);
     },690);
   }
   timer=setTimeout(()=>emit(0),650);
 }
 $('go').onclick=()=>{if(s.phase==='paused'?M.replay(s):M.begin(s))play()};
 $('again').onclick=()=>{if(M.replay(s))play()};
 function answer(key){
   const old=s.best;
   if(!M.pick(s,key))return;
   if(s.best>old){try{localStorage.setItem(record,String(s.best))}catch{storageError()}}
   clearTimeout(feedback);lights(key);tone(key);
   feedback=setTimeout(()=>lights(null),320);render();
 }
 pads.forEach((btn,key)=>btn.onclick=()=>answer(key));
 document.addEventListener('keydown',e=>{
   if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return;
   if(/^[1-4]$/.test(e.key))answer(Number(e.key)-1);
   else if(e.key.toLowerCase()==='r'&&M.replay(s))play();
 });
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden&&M.pause(s)){clearTimeout(timer);lights(null);render()}
 });
 render();
})();
