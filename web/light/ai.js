// ConvNetJS 4c3358a315b4d71f31a0d532eb5d1700e9e592ee. Concatenated from
// upstream src/ in compile/build.xml order. MIT, see convnet-license.txt.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const pad = $('pad'), ink = pad.getContext('2d'), eye = $('eye').getContext('2d');
  const starter = ['圆圈','山峰','波浪'];
  const training = [], lessons = [];
  let labels, net, strokes = [], active = null, vector = null, scores = [];
  const off = document.createElement('canvas');
  off.width = off.height = 84;
  const g = off.getContext('2d', {willReadFrequently:true});

  function example(kind, drift = 0) {
    const points = [];
    if (kind === 1) return [[[230,500],[450+drift*60,140],[670,500],[230,500]]];
    if (kind === 3) return [[[280,155],[620,155],[620,495],[280,495],[280,155]]];
    for (let i=0;i<=96;i++) {
      const a=i*Math.PI/48;
      if(kind===0) points.push([450+180*Math.cos(a),325+(180+drift*30)*Math.sin(a)]);
      else points.push([160+i*580/96,325-(91+drift*35)*Math.sin(a+0.25*drift)]);
    }
    return [points];
  }
  function trace(ctx, lines, width) {
    ctx.strokeStyle='#15594e';
    ctx.lineCap=ctx.lineJoin='round';
    ctx.lineWidth=width;
    ctx.beginPath();
    for (const line of lines) {
      ctx.moveTo(...line[0]);
      for (const p of line) ctx.lineTo(...p);
    }
    ctx.stroke();
  }
  // 先对齐中心，保持长宽比。每格用 6 × 6 个像素估算墨迹的深浅。
  function raster(lines) {
    let left=900,right=0,top=650,bottom=0;
    for(const line of lines) for (const [x,y] of line) {
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    const size=Math.max(right-left,bottom-top);
    if(size<16 || !lines.some(line=>line.length>1)) return null;
    const scale=68/size;
    g.clearRect(0,0,84,84);
    g.save();
    g.translate(42,42);
    g.scale(scale,scale);
    g.translate(-(left+right)/2,-(top+bottom)/2);
    trace(g,lines,7/scale);
    g.restore();
    const pixels=g.getImageData(0,0,84,84).data;
    const vec = new convnetjs.Vol(1,1,196,0);
    for(let y=0;y<84;y++) for(let x=0;x<84;x++){
      vec.w[Math.floor(y/6)*14+Math.floor(x/6)] += pixels[(y*84+x)*4+3]/(255*36);
    }
    return vec;
  }
  for(let i=0;i<8;i++) for(let j=0;j<3;j++){
    training.push({x:raster(example(j,(i-3.5)/3.5)),y:j});
  }
  // 从同一组初始权重出发，便于撤销并复现每一次教学。
  function train(){
    labels=starter.slice();
    const data=training.slice();
    for(const {x,name} of lessons){
      if(!labels.includes(name)) labels.push(name);
      for(let i=0;i<5;i++) data.push({x,y:labels.indexOf(name)});
    }
    net=new convnetjs.Net();
    net.makeLayers([{type:'input',out_sx:1,out_sy:1,out_depth:196},
      {type:'softmax',num_classes:labels.length}]);
    for(const block of net.getParamsAndGrads()) block.params.fill(0);
    const coach=new convnetjs.Trainer(net,{learning_rate:0.08,momentum:0,l2_decay:0.001});
    for(let round=0;round<6;round++) for(const row of data) coach.train(row.x,row.y);
    $('labels').replaceChildren();
    for(const name of labels){
      const b=document.createElement('button');
      b.textContent=name;
      b.onclick=()=>teach(name);
      $('labels').append(b);
    }
    $('count').textContent='24 张内置样本 · 你教了 '+lessons.length+' 张';
    $('unlearn').disabled=$('reset').disabled=!lessons.length;
    refresh();
  }
  // 每格先取整，再按小数部分从大到小补齐，显示值合计为 100%。
  function rounded(values){
    const integers=values.map(v=>Math.floor(v*100));
    const order=values.map((v,i)=>({i,part:v*100-integers[i]})).sort((a,b)=>b.part-a.part);
    const spare=100-integers.reduce((a,b)=>a+b,0);
    for(const {i} of order.slice(0,spare)) integers[i]++;
    return integers;
  }
  function refresh() {
    ink.clearRect(0,0,900,650);
    trace(ink,strokes,18);
    vector=raster(strokes);
    scores=vector ? Array.from(net.forward(vector).w) : [];
    const best=scores.indexOf(Math.max(...scores));
    const shown=rounded(scores);
    $('blank').hidden=!!strokes.length;
    $('guess').textContent=vector?'我猜是「'+labels[best]+'」':strokes.length?'再多画一点吧':'等你画好再猜';
    $('scores').replaceChildren();
    labels.forEach((name,i)=>{
      const row=document.createElement('div');
      const label=document.createElement('span'), bar=document.createElement('div');
      const value=document.createElement('span'), fill=document.createElement('i');
      if(i===best) row.className='top';
      label.textContent=name;
      bar.className='meter';
      fill.style.width=(shown[i]||0)+'%';
      bar.append(fill);
      value.textContent=vector?shown[i]+'%':'—';
      row.append(label,bar,value);
      $('scores').append(row);
    });
    eye.clearRect(0,0,14,14);
    if(vector) vector.w.forEach((v,i)=>{
      eye.fillStyle='rgba(18,76,62,'+v+')';
      eye.fillRect(i%14,Math.floor(i/14),1,1);
    });
    $('clear').disabled=$('undo').disabled=!strokes.length;
    for(const b of $('labels').children) b.disabled=!vector||lessons.length>=40;
    $('name').disabled=labels.length>=6||lessons.length>=40;
    $('add').disabled=!vector||$('name').disabled;
  }
  function teach(name){
    if(!vector||lessons.length>=40) return;
    const i=labels.indexOf(name);
    const before=i===-1?'现在得分 ':('的得分从 '+rounded(scores)[i]+'% 变为 ');
    const guess=labels[scores.indexOf(Math.max(...scores))];
    lessons.push({x:vector,name});
    train();
    $('notice').textContent='原来猜「'+guess+'」。这张图中，「'+name+'」'+before+rounded(scores)[labels.indexOf(name)]+'%。'+
      (lessons.length>=40?'样本已满，可撤回或重置。':'再画一张试试。');
  }
  $('new-label').onsubmit=e=>{
    e.preventDefault();
    const name=$('name').value.trim();
    if(!name||labels.includes(name)){
      $('notice').textContent='请换一个没用过的名字。已有类别可以直接点上方按钮。';
      return;
    }
    if(labels.length>=6) return;
    teach(name);
    $('name').value='';
  };
  function change(next){
    active=null;
    strokes=next;
    refresh();
    $('notice').textContent=lessons.length>=40?'样本已满，可撤回或重置。':
      vector?'猜得对吗？请给这张画标上正确答案。':'试试「正方形」，看看它怎么猜。';
  }
  for(const b of document.querySelectorAll('[data-shape]')) b.onclick=()=>change(example(+b.dataset.shape));
  $('undo').onclick=()=>change(strokes.slice(0,-1));
  $('clear').onclick=()=>change([]);
  $('unlearn').onclick=()=>{
    const last=lessons.pop();
    train();
    $('notice').textContent='已撤回上一张「'+last.name+'」。';
  };
  $('reset').onclick=()=>{
    lessons.length=0;
    $('name').value='';
    train();
    $('notice').textContent='已回到最初的 24 张样本。画板上的图可以继续试。';
  };
  function point(e){
    const r=pad.getBoundingClientRect();
    return [Math.min(900,Math.max(0,(e.clientX-r.left)*900/r.width)),
      Math.min(650,Math.max(0,(e.clientY-r.top)*650/r.height))];
  }
  pad.onpointerdown=e=>{
    if(active!==null||e.button!==0) return;
    pad.setPointerCapture(e.pointerId);
    active=e.pointerId;
    strokes.push([point(e)]);
    $('blank').hidden=true;
  };
  pad.onpointermove=e=>{
    if(e.pointerId!==active) return;
    const line=strokes.at(-1), p=point(e);
    trace(ink,[[line.at(-1),p]],18);
    line.push(p);
  };
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
    if(e.pointerId!==active) return;
    if(e.type==='pointerup') strokes.at(-1).push(point(e));
    change(strokes);
  };
  train();
})();
