"use strict";
(()=>{
// 所有设备、事件与读数均为合成。场景标签只用于评分和叠加显示。
const devices={
  L07:{street:"江湾街道",amp:.72,lux:44,seed:7},
  L12:{street:"青禾街道",amp:.61,lux:37,seed:12},
  L18:{street:"星湖街道",amp:.78,lux:51,seed:18},
  L23:{street:"云栖街道",amp:.67,lux:41,seed:23},
  L31:{street:"长风街道",amp:.81,lux:54,seed:31}
};
const modes=["mixed","dim","power","flicker","normal"];
const size=120, historySize=21;
const format="LampLab/1";
const defaults={format,device:"L07",mode:"mixed",limit:4.5,index:55,speed:1};
function valid(s){
  return !!s && s.format===format && Object.keys(devices).includes(s.device)
    && modes.includes(s.mode) && [1,2,5].includes(s.speed)
    && Number.isInteger(s.index) && s.index>=0 && s.index<size
    && Number.isFinite(s.limit) && s.limit>=1 && s.limit<=8 && Number.isInteger(s.limit*10);
}
function read(text){
  const obj=JSON.parse(text);
  if(!valid(obj)) throw new Error("文件格式或数值无效");
  const {device,mode,limit,index,speed}=obj;
  return {format,device,mode,limit,index,speed};
}
function samples(device,mode){
  const base=devices[device];
  let seed=base.seed;
  function random(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const noise=()=>random()+random()+random()+random()-2;
  const rows=[];
  for(let t=-historySize;t<size;t++){
    const phase=(t+base.seed)/7;
    let amp=base.amp+.009*Math.cos(phase)+.015*noise();
    let lux=base.lux+.52*Math.sin(phase)+.94*noise();
    // 四次短暂扰动模拟测量噪声，不是设备故障。
    if([12,42,72,104].includes(t)){
      amp+=[.045,.055,.071,.037][Math.floor(t/30)];
      lux+=1.2;
    }
    const fault=t>=23&&t<29?"dim":t>=53&&t<60?"power":t>=88&&t<95?"flicker":"";
    const label=(mode==="mixed"||mode===fault)?fault:"";
    if(label==="dim"){amp*=.922;lux*=.911;}
    if(fault==="power"){
      // 同一设备在不同情景下保持其余时刻完全一致。
      const a=.003+random()*.004,b=.5+random()*.6;
      if(label==="power"){amp=a;lux=b;}
    }
    if(label==="flicker"){
      const factor=t%2?.79:.31;
      amp*=factor;
      lux*=factor;
    }
    rows.push({amp:+amp.toFixed(3),lux:+lux.toFixed(1),label});
  }
  return rows;
}
function median(values){
  const v=values.slice().sort((a,b)=>a-b),i=Math.floor(v.length/2);
  return v.length%2?v[i]:(v[i-1]+v[i])/2;
}
function deviation(value,prior,floor){
  const center=median(prior);
  const mad=median(prior.map(v=>Math.abs(v-center)));
  const z=Math.abs(value-center)/Math.max(1.4826*mad,floor);
  return {center,mad,z};
}
function detect(rows){
  return rows.slice(historySize).map((r,i)=>{
    const prev=rows.slice(i,i+historySize);
    const cur=deviation(r.amp,prev.map(p=>p.amp),.012);
    const light=deviation(r.lux,prev.map(p=>p.lux),.7);
    return {...r,cur,light,score:Math.max(cur.z,light.z)};
  });
}
function evaluate(rows,limit){
  let tp=0,fp=0,fn=0;
  rows.forEach(p=>{
    if(p.score>=limit){if(p.label)tp++;else fp++;}
    else if(p.label)fn++;
  });
  const ratio=n=>n?(100*tp/n).toFixed(1)+"%":"—";
  return {tp,fp,fn,precision:ratio(tp+fp),recall:ratio(tp+fn)};
}
function starts(rows,limit){
  return rows.flatMap((p,i)=>p.score>=limit&&(!i||rows[i-1].score<limit)?[i]:[]);
}
function timeText(i){
  return (19+Math.floor(i/60))+":"+String(i%60).padStart(2,"0");
}
function startLab(){
  const $=id=>document.getElementById(id);
  const plot=$("plot"), seek=$("seek");
  let s={...defaults}, rows=[], alarms=[], timer=null, autosave=true;
  let xAt,yAt,plotWidth,plotHeight;
  function info(text){$("notice").textContent=text;}
  function save(){
    if(!autosave)return;
    try{localStorage.setItem(format,JSON.stringify(s));}
    catch{autosave=false;info("浏览器不允许自动保存，请用“导出存档”保留进度。");}
  }
  function node(tag,attrs,text){
    const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
    if(text!==undefined)n.textContent=text;
    plot.appendChild(n);
    return n;
  }
  function draw(){
    plotWidth=plot.clientWidth||700;
    plotHeight=plot.clientHeight||260;
    const w=plotWidth,h=plotHeight,left=38,right=w-23,top=21,bot=h-29;
    const channelHeight=(bot-top-18)/2;
    const start=c=>top+c*(channelHeight+18);
    xAt=i=>left+(right-left)*i/(size-1);
    yAt=(c,value)=>start(c)+channelHeight*(1-value/(c?60:1));
    plot.replaceChildren();
    plot.setAttribute("viewBox","0 0 "+w+" "+h);
    const line=(x1,y1,x2,y2,cls)=>node("line",{x1,y1,x2,y2,class:cls});
    const text=(x,y,t,anchor="middle")=>node("text",{x,y,"text-anchor":anchor},t);
    for(let i=0;i<size;i+=5){
      const x=xAt(i);
      line(x,top,x,bot,i%30?"gridline":"axis");
      if(i%(w<470?60:30)===0)text(x,h-9,timeText(i));
    }
    text(right,h-9,timeText(size-1));
    const unit=xAt(1)-xAt(0);
    for(let i=0;i<rows.length;){
      if(!rows[i].label){i++;continue;}
      const first=i;
      do{i++;}while(i<rows.length&&rows[i].label);
      node("rect",{x:xAt(first)-unit/2,y:top,width:(i-first)*unit,height:bot-top,class:"fault"});
    }
    for(const c of [0,1]){
      const values=c?[60,30,0]:[1,.5,0];
      for(const v of values){
        const y=yAt(c,v);
        line(left,y,right,y,"axis");
        text(left-7,y+4,c?String(v):v.toFixed(1),"end");
      }
      const points=rows.map((p,i)=>xAt(i).toFixed(2)+","+yAt(c,c?p.lux:p.amp).toFixed(2)).join(" ");
      node("polyline",{points,class:"trace ch"+c});
    }
    rows.forEach((p,i)=>{
      if(p.score>=s.limit)node("path",{d:"M"+xAt(i)+" 6 l4 4 -4 4 -4 -4 Z",class:"mark"});
    });
    node("line",{id:"cursor",y1:top-2,y2:bot+2,class:"cursor"});
    for(const c of [0,1]) node("circle",{id:"dot"+c,r:4.5,class:"dot ch"+c});
    show();
  }
  function show(){
    const i=s.index,p=rows[i],alarm=p.score>=s.limit;
    const time=timeText(i), x=xAt(i);
    const label={dim:"轻微衰减",power:"短时断电",flicker:"间歇闪烁"}[p.label]||"正常波动";
    const detail=alarm?(p.label?"命中":"误报"):(p.label?"漏报":"正常");
    $("clock").textContent=time;
    seek.value=String(i);
    seek.setAttribute("aria-valuetext",time+"，"+label+"，"+detail);
    $("amp").textContent=p.amp.toFixed(3);
    $("lux").textContent=p.lux.toFixed(1);
    $("score").textContent=p.score.toFixed(2);
    $("score").parentElement.classList.toggle("trigger",alarm);
    $("badge").textContent=detail+" · "+time;
    $("badge").dataset.flag=String(alarm||!!p.label);
    $("why").textContent=label+"。电流偏离 "+p.cur.z.toFixed(2)+"，照度偏离 "+p.light.z.toFixed(2)+"。"
      +(alarm?"至少一路达到阈值。":"两路均低于阈值。");
    $("cursor").setAttribute("x1",x);
    $("cursor").setAttribute("x2",x);
    [p.amp,p.lux].forEach((value,c)=>{
      $("dot"+c).setAttribute("cx",x);$("dot"+c).setAttribute("cy",yAt(c,value));
    });
  }
  function compare(){
    $("cut").textContent=s.limit.toFixed(1);
    const base=evaluate(rows,3), now=evaluate(rows,s.limit);
    function fill(id,v){
      const cells=$(id).cells;
      const values=[v.tp,v.fp,v.fn,v.precision,v.recall];
      values.forEach((value,i)=>cells[i+1].textContent=String(value));
    }
    fill("reference",base);fill("current",now);
    $("current").cells[0].textContent="当前 "+s.limit.toFixed(1);
    const delta=n=>n>0?"增加 "+n+" 点":n<0?"减少 "+(-n)+" 点":"不变";
    $("difference").textContent="对比固定阈值，误报"+delta(now.fp-base.fp)+"，漏报"+delta(now.fn-base.fn)+"。标注故障共 "+(now.tp+now.fn)+" 点。";
    alarms=starts(rows,s.limit);
    $("next").disabled=alarms.length===0;
    draw();
  }
  function setPlayback(on){
    clearInterval(timer);timer=null;
    if(on){
      if(s.index===size-1){s.index=0;show();}
      timer=setInterval(()=>{
        s.index++;show();save();
        if(s.index>=size-1)setPlayback(false);
      },1000/s.speed);
    }
    $("play").textContent=on?"暂停":"播放";
  }
  function rebuild(){
    setPlayback(false);
    for(const k of ["device","mode","speed","limit"])$(k).value=String(s[k]);
    rows=detect(samples(s.device,s.mode));
    $("handoff").href="../civic.html?from=lab&street="+encodeURIComponent(devices[s.device].street);
    compare();
    save();
  }
  function jump(i){
    setPlayback(false);
    s.index=Math.max(0,Math.min(size-1,Math.round(i)));
    show();save();
  }
  for(const key of ["device","mode"])$(key).onchange=e=>{
    s[key]=e.target.value;
    if(key==="mode")s.index=({mixed:55,dim:25,power:55,flicker:90,normal:12})[s.mode];
    rebuild();
  };
  $("play").onclick=()=>setPlayback(timer===null);
  $("speed").onchange=e=>{s.speed=Number(e.target.value);if(timer!==null)setPlayback(true);save();};
  $("limit").oninput=e=>{s.limit=Number(e.target.value);compare();save();};
  $("next").onclick=()=>{if(alarms.length)jump(alarms.find(i=>i>s.index)??alarms[0]);};
  $("reset").onclick=()=>{s={...defaults};rebuild();info("已恢复江湾街道的混合故障场景。");};
  seek.oninput=e=>jump(Number(e.target.value));
  plot.onclick=e=>{
    const x=e.clientX-plot.getBoundingClientRect().left;
    jump((x-xAt(0))/(xAt(1)-xAt(0)));
  };
  $("export").onclick=()=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:"application/json"}));
    a.download="LampLab-"+s.device+"-"+s.mode+".json";
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  $("load").onclick=()=>{setPlayback(false);$("file").click();};
  $("file").onchange=async e=>{
    const f=e.target.files[0];e.target.value="";
    if(!f)return;
    let next;
    try{
      if(f.size>4096)throw new Error("文件太大");
      next=read(await f.text());
    }catch{
      info("读档失败。请选择本实验导出的 JSON 文件，当前设置已保留。");
      return;
    }
    s=next;rebuild();info("已恢复 "+s.device+" 与 "+timeText(s.index)+" 的实验进度，回放已暂停。");
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden)setPlayback(false);});
  try{
    const raw=localStorage.getItem(format);
    if(raw)s=read(raw);
  }catch{info("无法恢复上次进度，已采用初始设置。可读取本地 JSON 存档。");}
  rebuild();
  if(typeof ResizeObserver==="function"){
    new ResizeObserver(()=>{
      if(plot.clientWidth!==plotWidth||plot.clientHeight!==plotHeight)draw();
    }).observe(plot);
  }else window.addEventListener("resize",draw);
}
// The agent only uses this deterministic experiment. Never open a saved lab on its page.
const api=Object.freeze({samples,detect,evaluate,devices:Object.keys(devices)});
if(typeof module!=="undefined"&&module.exports)module.exports=api;
else {
  globalThis.LampMath=api;
  if(typeof document!=="undefined"&&document.getElementById("plot")&&document.getElementById("seek"))startLab();
}
})();
