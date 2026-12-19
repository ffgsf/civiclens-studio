(() => {
  'use strict';
  const P=CranePhysics, $=id=>document.getElementById(id);
  const render=CraneArt.create($('scene'));
  const prefersQuiet=matchMedia('(prefers-reduced-motion: reduce)');
  const key='civiclens.crane.challenge.1', recordKey='civiclens.crane.best.1';
  const held=new Map(), fields=['gravity','rope','speed'], outputs=['gval','rval','sval'];
  let storage=true;
  function remember(k,value) {
    try {
      if (value===undefined) return localStorage.getItem(k);
      if (value===null) localStorage.removeItem(k);
      else localStorage.setItem(k,value);
    } catch {
      storage=false;
      $('store').textContent='目前只能在这个页面内续局，刷新会丢失进度。';
    }
  }
  let best=Number(remember(recordKey));
  if(!Number.isInteger(best)||best<0||best>1050) best=0;
  let challenge=P.restore(remember(key)), lab=P.start(true), labPlayed=false;
  let s=challenge||P.start(), begun=!!challenge, running=false;
  let now=0, last=null, owed=0, sequence=0, frame=0;
  const records=[];
  const slots=Array.from({length:P.ROUNDS},()=>$('progress').appendChild(document.createElement('i')));
  const description=p=>p.error===0?'正中':(p.error<0?'偏左 ':'偏右 ')+Math.abs(p.error).toFixed(1)+' px';
  const aiming=()=>s.stage==='aim';
  function save() {
    if (s.lab||!begun) return;
    challenge=s;
    remember(key,s.stage==='done'?null:P.pack(s));
  }
  function direction() {
    const dirs=[...held.values()], left=dirs.includes(-1), right=dirs.includes(1);
    $('left').classList.toggle('pressed',left);
    $('right').classList.toggle('pressed',right);
    return Number(right)-Number(left);
  }
  function clear(){held.clear();direction()}
  function paint() {
    render(s,prefersQuiet.matches?0:now,prefersQuiet.matches);
    if(s.lab) {
      const p=P.predict(s.cart,P.settings(s));
      $('forecast').textContent=(aiming()?'预计 ':'')+description(p);
    }
  }
  function refresh() {
    const done=s.stage==='done', practice=!!s.lab, score=P.points(s);
    $('lab').setAttribute('aria-pressed',String(practice));
    $('challenge').setAttribute('aria-pressed',String(!practice));
    $('round').textContent=practice?'练习区':done?'已完成':'第 '+(s.rounds.length+1)+' 箱';
    $('best').textContent=best;
    $('score').textContent=score.total;
    $('readout').hidden=$('tuning').hidden=!practice;
    $('scoreboard').hidden=$('progress').hidden=practice;
    slots.forEach((box,i)=>{
      const landed=s.rounds[i]||(s.rounds.length===i&&s.stage==='result'?s.cart:null);
      if(landed) box.className=P.predict(landed,P.settings({...s,lab:null,rounds:s.rounds.slice(0,i)})).hit?'hit':'miss';
      else box.className=s.rounds.length===i?'now':'';
    });
    $('pause').disabled=!begun||done;
    $('pause').textContent=begun&&!running&&!done?'继续':'暂停';
    $('restart').disabled=!begun;
    $('release').disabled=running&&!aiming();
    $('left').disabled=$('right').disabled=done||(begun&&(!running||!aiming()));
    $('release').textContent=done?'再玩一局':!begun?(practice?'开始练习':'开始挑战'):!running?'继续吊运':aiming()?'松钩 ↓':s.stage==='air'?'落下中…':'已落地';
    $('shade').hidden=running||!begun;
    $('stateTitle').textContent=done?'本轮 '+score.total+' 分':'吊运暂停';
    $('stateMessage').textContent=done?'成功 '+score.hits+' / 6　·　正中 '+score.perfect+' 箱':
      (practice?'练习进度保留在本页。':'第 '+(s.rounds.length+1)+' 箱，点击继续吊运。');
    let tip='按住左右键移动，让货箱完整落在绿色甲板上。';
    if (done) tip='本轮完成。要研究松钩时机，可以试试调参练习。';
    else if(begun&&!running) tip='继续后从刚才的状态接着玩。';
    else if(s.stage==='air') tip='松钩后还会向前飞，船也在动。';
    else if(s.stage==='result') {
      const p=P.predict(s.cart,P.settings(s));
      tip=(p.perfect?'正中！':p.hit?'装船成功。':'未能装船。')+description(p)+(practice?'':'　+'+score.bonus+' 分');
    } else if(practice) tip='试着调节下方参数，再用同一个松钩时刻对照。';
    else if(s.rounds.length>=2) tip='预测线已隐藏。先稳住吊绳，再估计船会驶到哪里。';
    else if(running) tip='白点是箱底轨迹。看准船的走向，提前松钩。';
    $('message').textContent=tip;
    if(storage) $('store').textContent=practice?'练习只留在本页，不覆盖挑战进度。':
      done?'本轮已结束，最佳分保存在这个浏览器。':'挑战自动保存在本浏览器，练习不计分。';
    if(practice) {
      fields.forEach((f,i)=>{
        $(f).disabled=!aiming();
        $(f).value=s.lab[f];
        $(outputs[i]).value=s.lab[f]+[' px/s²',' px',' rad/s'][i];
      });
      $('defaults').disabled=!aiming();
      $('replay').disabled=!aiming()||!s.last;
      $('records').textContent=records.join('\n')||'松钩后会保留最近两次落点，方便比较。';
    }
    paint();
  }
  function play() {
    if(running||s.stage==='done')return;
    last=null;owed=0;running=begun=true;
    if(s.lab)labPlayed=true;
    save();refresh();frame=requestAnimationFrame(loop);
  }
  function pause() {
    if (!running) return;
    running=false;cancelAnimationFrame(frame);clear();save();refresh();
  }
  function change(practice) {
    if(!!s.lab===practice)return;
    pause();
    s=practice?lab:challenge||P.start();
    begun=practice?labPlayed:!!challenge;
    refresh();
  }
  function restart() {
    const practice=!!s.lab;
    if(begun&&s.stage!=='done'&&!confirm(practice?'清除本页练习记录并恢复初始参数？':'重新开始会替换当前未完成的挑战，继续吗？'))return;
    clear();
    s=P.start(practice);
    if(practice){lab=s;records.length=0;sequence=0}
    if(running){last=null;owed=0;save();refresh()}
    else play();
  }
  function release() {
    if(s.stage==='done')return restart();
    if(!running)return play();
    if(P.drop(s)){clear();save();refresh()}
  }
  function loop(stamp) {
    if(!running)return;
    const diff=last===null?0:Math.min(.1,Math.max(0,(stamp-last)/1000));
    last=stamp;owed+=diff;now+=diff;
    const values=[...held.values()];
    const dir=Number(values.includes(1))-Number(values.includes(-1));
    while(owed>=P.DT) {
      owed-=P.DT;
      const event=P.advance(s,dir);
      if(!event)continue;
      if(event==='land'&&s.lab) {
        const p=P.predict(s.cart,P.settings(s));
        records.unshift('第 '+(++sequence)+' 次　重力 '+s.lab.gravity+'　绳长 '+s.lab.rope+'　船速 '+s.lab.speed+'　飞行 '+p.flight.toFixed(2)+' 秒　'+description(p));
        records.length=Math.min(records.length,2);
      }
      if(event==='done') {
        running=false;clear();
        best=Math.max(best,P.points(s).total);
        remember(recordKey,String(best));
      }
      save();refresh();
      if(!running)return;
    }
    paint();frame=requestAnimationFrame(loop);
  }
  $('challenge').onclick=()=>change(false);
  $('lab').onclick=()=>change(true);
  $('release').onclick=release;
  $('pause').onclick=()=>running?pause():play();
  $('restart').onclick=restart;
  fields.forEach(id=>{
    $(id).oninput=()=>{
      if(s.lab&&aiming()){s.lab[id]=Number($(id).value);refresh()}
    };
  });
  $('defaults').onclick=()=>{if(s.lab&&aiming()){s.lab=P.start(true).lab;refresh()}};
  $('replay').onclick=()=>{
    if(!P.replay(s))return;
    clear();if(!running)play();else refresh();
  };
  function hold(key,dir) {
    if(!begun) play();
    if(running&&aiming()){held.set(key,dir);direction()}
  }
  for(const [id,dir] of [['left',-1],['right',1]]) {
    const button=$(id);
    button.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      hold(e.pointerId,dir);
    };
    button.oncontextmenu=e=>e.preventDefault();
    button.onpointerup=button.onlostpointercapture=button.onpointercancel=e=>{
      held.delete(e.pointerId);direction();
    };
  }
  const controls={ArrowLeft:-1,ArrowRight:1,KeyA:-1,KeyD:1};
  document.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input,summary'))return;
    if(e.code==='KeyP'||e.code==='Escape') {
      if(!e.repeat&&begun&&s.stage!=='done'){if(running)pause();else if(e.code==='KeyP')play()}
    } else if(e.code==='Space') {
      if(!running&&e.target.matches('button:not(#release):not([aria-pressed=true])'))return;
      e.preventDefault();if(!e.repeat)release();
    } else if(Object.hasOwn(controls,e.code)) {
      e.preventDefault();if(!e.repeat)hold(e.code,controls[e.code]);
    }
  });
  document.addEventListener('keyup',e=>{if(held.delete(e.code))direction()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
  window.addEventListener('blur',pause);
  window.addEventListener('pagehide',pause);
  refresh();
})();
