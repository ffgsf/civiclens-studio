'use strict';
(()=>{
  const $=id=>document.getElementById(id), sea=Harbor($('water')), key='civiclens.harbor.v1';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let g=Voyage.fresh(),best=0,last=performance.now(),clock=0,drag=null,audio=null,enabled=false,lastTurn=0;
  try{const n=Number(localStorage.getItem(key));if(Number.isSafeInteger(n)&&n>0)best=n}catch{}
  function beep(freq){
    if(!audio||!enabled)return;
    const osc=audio.createOscillator(),volume=audio.createGain(),t=audio.currentTime;
    osc.frequency.value=freq;osc.type=freq<200?'triangle':'sine';
    volume.gain.setValueAtTime(.055,t);volume.gain.exponentialRampToValueAtTime(.001,t+.24);
    osc.connect(volume);volume.connect(audio.destination);osc.start();osc.stop(t+.25);
  }
  $('sound').onclick=()=>{
    try{
      audio=audio||new AudioContext();audio.resume();enabled=!enabled;
      $('sound').textContent=enabled?'音效开':'音效关';$('sound').setAttribute('aria-pressed',String(enabled));beep(660);
    }catch{$('announce').textContent='此浏览器未启用音频，可继续静音游戏。'}
  };
  function stats(){
    $('score').textContent=g.score;$('time').textContent=Math.ceil(Voyage.seconds-g.time)+' s';
    $('record').textContent=best;$('tide').style.transform='scaleX('+(1-g.time/Voyage.seconds)+')';
    $('combo').hidden=g.streak<2||g.mode!=='sailing';$('combo').textContent='连收 × '+g.streak;
  }
  function render(){
    const run=g.mode==='sailing',rest=g.mode==='paused',done=g.mode==='done';
    drag=null;$('menu').hidden=run;
    $('pause').disabled=!(run||rest);$('pause').textContent=rest?'继续':'暂停';
    $('reset').disabled=g.mode==='ready';$('left').disabled=$('right').disabled=!run;
    if(rest||done){
      $('tag').textContent=done?'航 行 结 束　/　60 s':'航 行 暂 停';
      $('heading').textContent=done?g.score+' 分':'靠岸休息';
      $('lead').textContent=done?'收信 '+g.caught+' 封，碰礁 '+g.hits+' 次，最长连收 '+g.bestStreak+' 封。':'已接住 '+g.caught+' 封信，按空格或下方按钮继续。';
      $('start').textContent=done?'再航一次 →':'继续航行 →';
    }
    if(done){
      const high=g.score>best;best=Math.max(best,g.score);
      $('announce').textContent=(high?'刷新纪录！':'航行结束。')+$('lead').textContent;
      try{localStorage.setItem(key,String(best))}catch{$('announce').textContent+=' 最高分仅在本页有效。'}
    }
    stats();sea.draw(g,clock);
  }
  function start(){g=Voyage.start();$('announce').textContent='';last=performance.now();render();beep(550)}
  function toggle(){
    if(g.mode==='ready'||g.mode==='done')return start();
    Voyage.pause(g);last=performance.now();render();
  }
  $('start').onclick=$('pause').onclick=toggle;$('reset').onclick=start;
  function move(dir){Voyage.steer(g,g.target+dir)}
  $('left').onclick=()=>move(-1);$('right').onclick=()=>move(1);
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.code==='Space'||e.code==='KeyP'){
      if(e.target.tagName==='BUTTON'&&e.code==='Space'&&e.target.matches(':focus-visible'))return;
      e.preventDefault();if(!e.repeat)toggle();
    }
    if(g.mode!=='sailing')return;
    if(['ArrowLeft','ArrowRight','KeyA','KeyD'].includes(e.code)){
      e.preventDefault();
      if(!e.repeat||performance.now()-lastTurn>135){
        move(e.code==='ArrowLeft'||e.code==='KeyA'?-1:1);lastTurn=performance.now();
      }
    }
  });
  const field=$('water');
  function point(e){Voyage.steer(g,sea.laneAt(e.clientX-field.getBoundingClientRect().left))}
  field.onpointerdown=e=>{
    if(g.mode!=='sailing'||!e.isPrimary)return;
    drag=e.pointerId;field.setPointerCapture(drag);point(e);
  };
  field.onpointermove=e=>{if(drag===e.pointerId)point(e)};
  field.onpointerup=field.onpointercancel=field.onlostpointercapture=()=>{drag=null};
  function suspend(){if(g.mode==='sailing')toggle()}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  addEventListener('blur',suspend);
  addEventListener('resize',()=>{sea.size();sea.draw(g,clock)});
  function frame(now){
    const dt=Math.max(0,(now-last)/1000);last=now;
    if(g.mode==='sailing'){
      if(dt>1)suspend();
      else{
        const count=g.caught,hit=g.hits;
        Voyage.tick(g,dt);
        if(g.caught>count)beep(540+Math.min(g.streak,5)*60);
        if(g.hits>hit)beep(110);
        if(g.mode==='done')render();else stats();
      }
    }
    if(g.mode==='sailing'||(g.mode==='ready'&&!reduced.matches)){
      if(!reduced.matches)clock+=dt;
      sea.draw(g,clock);
    }
    requestAnimationFrame(frame);
  }
  render();requestAnimationFrame(frame);
})();
