/* 浏览器层。所有 API 地址由 forecast.js 固定生成，存档不含可执行标记或请求地址。 */
(() => {
  "use strict";
  const F = window.Outside;
  const $ = id => document.getElementById(id);
  const write = (id, value) => { $(id).textContent = value; };
  const key = "civiclens.outside.v1";
  const paths = {
    compass:'M12 2a10 10 0 1 0 .01 0 M17 7l-3.2 6.8L7 17l3.2-6.8Z',
    pin:'M20 10c0 5.3-8 12-8 12S4 15.3 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
    save:'M4 15v5h16v-5 M12 3v12 M7 10l5 5 5-5',
    folder:'M2 6h8l2 3h10l-2 11H3Z M2 7V4h7l2 2h9v2',
    rise:'M2 18h20 M6 15a6 6 0 0 1 12 0 M12 7V1m-3 3 3-3 3 3 M3 7l2 2 M21 7l-2 2 M5 21h14',
    set:'M2 18h20 M6 15a6 6 0 0 1 12 0 M12 7V1M9 4l3 3 3-3 M3 7l2 2 M21 7l-2 2 M5 21h14',
    camera:'M2 8h5l2-4h6l2 4h5v12H2z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    walk:'M14 2a2 2 0 1 1-.01 0 M5 11l2-3 5-1 4 4 4 1M12 7l-2 6 6 3 2 6 M10 13l-1 4-4 5',
    copy:'M9 9h12v13H9Z M5 16H2V2h12v3',
    drop:'M12 2c-2 4-7 9-7 13a7 7 0 0 0 14 0c0-4-5-9-7-13Z',
    rain:'M8 18l-1 3m5-3-1 3m5-3-1 3',
    snow:'M7 18v4m-2-2h4m7-2v4m-2-2h4',
    storm:'M14 14l-4 5h4l-3 4',
    fog:'M5 18h14M8 21h9',
    unknown:'M8 8a4 4 0 1 1 6 3.5q-2 1-2 3 M12 19v.5'
  };
  const svg = body => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
  const path = name => paths[name] ? '<path d="'+paths[name]+'"/>' : '';
  const icon = name => svg(path(name));
  document.querySelectorAll("[data-icon]").forEach(el=>{el.innerHTML=icon(el.dataset.icon);});
  const sun = '<g stroke="#ce761b"><circle cx="12" cy="12" r="5" fill="#ffd375"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></g>';
  const cloud = '<path d="M6 15a4 4 0 0 1 .3-8 6 6 0 0 1 11.4 1.2A3.4 3.4 0 0 1 18 15Z" fill="#dfedee"/>';
  function weatherIcon(code) {
    const kind = F.weather(code)[1];
    if(kind==="sun")return svg(sun);
    if(kind==="unknown")return icon(kind);
    if(kind==="partly")return svg('<g transform="translate(0 -1) scale(.68)">'+sun+'</g><g transform="translate(1 3)">'+cloud+'</g>');
    return svg(cloud+path(kind));
  }
  let state=F.fresh(), snapshot=false, normalized, stamp, pending=null;
  const places=[...F.CITIES];
  const minute=v=>v==null?"—":F.clock(v);
  function notice(message="") {
    write("notice",message);
    $("notice").hidden=!message;
  }
  function saveLocal() {
    try {localStorage.setItem(key,JSON.stringify(state));write("persist","已在本浏览器暂存");}
    catch {write("persist","浏览器存储不可用，请下载 JSON 保存");}
  }
  function selectCity(c) {
    let choice=places.findIndex(p=>p.lat===c.lat&&p.lon===c.lon&&p.name===c.name&&p.region===c.region);
    if(choice<0) {places.push(c);choice=places.length-1;}
    $("place").replaceChildren(...places.map((p,i)=>{
      const item=document.createElement("option");
      item.value=String(i);item.textContent=[p.name,p.region].filter(Boolean).join(" · ");
      return item;
    }));
    $("place").value=String(choice);
  }
  function buttons(id,key) {
    for(const button of $(id).querySelectorAll("button")) {
      button.setAttribute("aria-pressed",String(button.dataset.key===key));
    }
  }
  const dayName=date=>"周"+"日一二三四五六"[new Date(date+"T00:00:00Z").getUTCDay()];
  function week() {
    $("days").replaceChildren(...normalized.days.map((d,i)=>{
      const row=document.createElement("button");
      row.className="day";
      row.dataset.key=String(i);
      const [label]=F.weather(d.code);
      row.setAttribute("aria-label",d.date+" "+dayName(d.date)+" "+label+"，低温"+F.value(d.low,"度")+"，高温"+F.value(d.high,"度")+"，最高降水概率"+F.value(d.rain,"%"));
      // 只插入已核验的数值、日期与固定标签。
      row.innerHTML='<span>'+dayName(d.date)+'<small>'+d.date.slice(5).replace("-","/")+'</small></span>'+weatherIcon(d.code)+
        '<span>'+label+'</span><b><span>'+F.value(d.low,"°")+'</span> / '+F.value(d.high,"°")+'</b><span class="rain">'+icon("drop")+F.value(d.rain,"%")+'</span>';
      row.onclick=()=>{state.index=i;showDay();saveLocal();};
      return row;
    }));
  }
  function drawChart(day) {
    const temps=day.hours.map(h=>h.temp).filter(t=>t!==null);
    const low=temps.length?Math.floor(Math.min(...temps))-2:0;
    const high=temps.length?Math.ceil(Math.max(...temps))+2:30;
    const x=h=>62+36*h;
    const y=t=>174-150*(t-low)/(high-low);
    const label=(px,py,str)=>'<text class="chartLabel" text-anchor="middle" x="'+px+'" y="'+py+'">'+str+'</text>';
    let content='<rect x="'+(x(state.hour)-17)+'" y="6" width="34" height="172" rx="7" fill="#f9ebcf"/>';
    for(let i=0;i<=3;i++) {
      const py=174-i*50;
      content+='<path stroke="#e4e6d9" d="M44 '+py+'H908"/>'+label(21,py+4,F.value(low+i*(high-low)/3,"°"))+label(932,py+4,F.value(i*100/3,"%"));
    }
    let line="",points="";
    for(const h of day.hours) {
      const px=x(h.hour),active=h.hour===state.hour;
      if(h.rain==null)content+=label(px,169,"—");
      else content+='<rect x="'+(px-9)+'" y="'+(174-1.5*h.rain)+'" width="18" height="'+(1.5*h.rain)+'" rx="3" fill="'+(active?"#287c82":"#a4ced4")+'"/>';
      if(h.temp!==null) {
        const py=y(h.temp);
        line+=(h.hour&&day.hours[h.hour-1].temp!==null?"L":"M")+px+" "+py;
        points+='<circle cx="'+px+'" cy="'+py+'" r="'+(active?5:3)+'" stroke="#c85e36" stroke-width="2" fill="'+(active?"#c85e36":"#fffefa")+'"/>';
      }
      content+=label(px,197,String(h.hour).padStart(2,"0"));
    }
    $("chart").innerHTML='<svg role="img" aria-label="24 小时气温折线和降水概率柱图。用下方滑块查看具体数值。" viewBox="0 0 954 210">'+content+'<path class="chartTemp" d="'+line+'"/>'+points+'</svg>';
  }
  function inspect(scroll=false) {
    const day=normalized.days[state.index], h=day.hours[state.hour], hour=F.clock(h.hour*60);
    $("hour").value=h.hour;
    write("hourLabel",hour);
    $("hour").setAttribute("aria-valuetext",hour);
    write("hourText",[hour,F.weather(h.code)[0],F.value(h.temp,"°C"),"降水 "+F.value(h.rain,"%"),"风速 "+F.value(h.wind," km/h"),"云量 "+F.value(h.cloud,"%")].join("　"));
    drawChart(day);
    const box=$("chart").parentElement;
    if(scroll&&box.scrollWidth>box.clientWidth)box.scrollLeft=box.scrollWidth*(62+36*h.hour)/954-box.clientWidth/2;
  }
  function text() {
    const day=normalized.days[state.index], picks=F.suggest(day,state.preference,stamp);
    for(const k of ["photo","walk"]) {
      const slot=picks[k];
      $(k).classList.toggle("none",!slot);
      write(k,slot?F.period(slot.hour):"没有匹配时段");
      write(k+"Info",slot?F.describe(slot).slice(12):"可改选其他日期或时段，或考虑室内活动。");
    }
    buttons("pref",state.preference);buttons("mode",state.mode);
    $("output").value=F.compose({...state,day,picks,stamp,offset:normalized.offset,snapshot},state.mode);
    write("copyInfo","");
  }
  function showDay() {
    const day=normalized.days[state.index], demo=state.source==="demo";
    write("source",demo?"虚构示例":snapshot?"存档快照":"联网预报");
    $("source").classList.toggle("live",!demo&&!snapshot);
    write("city",state.place.name);
    $("city").classList.toggle("long",state.place.name.length>7);
    write("date",day.date+"　"+dayName(day.date));
    write("today",F.weather(day.code)[0]);
    write("degrees",F.value(day.low,"°")+" – "+F.value(day.high,"°C"));
    write("rise",minute(day.rise));write("set",minute(day.set));
    write("stamp",demo?"离线样本，点击上方按钮查询实际天气。":(state.place.region?state.place.region+" · ":"")+"获取于当地 "+stamp+(snapshot?"，仅回放当时的计划。":""));
    write("timezone",normalized.zone+" · "+F.offsetName(normalized.offset)+" · 当地时间");
    write("credit",demo?"示例数据不代表真实天气":"天气数据 · ");
    $("attribution").hidden=demo;
    buttons("days",String(state.index));
    inspect(true);text();
  }
  function render() {
    normalized=F.normalize(state.raw);
    stamp=state.source==="forecast"?F.localStamp(state.fetched,normalized.offset):"";
    $("interest").value=state.interest;
    selectCity(state.place);week();showDay();
    const selected=$("days").children[state.index];
    $("days").scrollLeft=selected.offsetLeft-$("days").children[0].offsetLeft;
  }
  function resetRequest() {
    if(pending)pending.abort();
    pending=null;
    for(const id of ["forecast","find","place"])$(id).disabled=false;
  }
  async function request(url,apply,loading) {
    resetRequest();
    const controller=new AbortController();
    pending=controller;
    for(const id of ["forecast","find","place"])$(id).disabled=true;
    const timer=setTimeout(()=>controller.abort(),12000);
    notice(loading);
    try {
      const res=await fetch(url,{signal:controller.signal,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store"});
      if(!res.ok)throw Error("http");
      const payload=await res.json();
      if(pending!==controller)return;
      notice(); apply(payload);
    } catch {
      if(pending===controller)notice((controller.signal.aborted?"请求超时。":"查询失败或数据不完整。")+"下方手帐未替换，请稍后重试或加载示例。");
    } finally {
      clearTimeout(timer);
      if(pending===controller)resetRequest();
    }
  }
  $("forecast").onclick=()=>{
    const place=places[Number($("place").value)];
    request(F.forecastURL(place),raw=>{
      const next=F.validate({...state,source:"forecast",place,fetched:Date.now(),raw,index:0});
      state=next;snapshot=false;render();saveLocal();
    },"正在获取"+place.name+"的七日天气…");
  };
  $("place").onchange=()=>notice("点击「查询七日预报」更新手帐，当前仍显示"+state.place.name+"的数据。");
  $("more").onclick=()=>{
    $("finder").hidden=!$("finder").hidden;
    $("more").setAttribute("aria-expanded",String(!$("finder").hidden));
    if(!$("finder").hidden)$("keyword").focus();
  };
  $("finder").onsubmit=e=>{
    e.preventDefault();
    const q=$("keyword").value.trim();
    if(q.length<2)return notice("请输入至少两个字符。");
    $("results").replaceChildren();
    request(F.searchURL(q),payload=>{
      const list=F.locations(payload);
      if(!list.length)return notice("没找到匹配城市，请换一下拼写或尝试拼音。");
      $("results").replaceChildren(...list.map(place=>{
        const button=document.createElement("button");
        button.type="button";button.textContent=[place.name,place.region].filter(Boolean).join(" · ");
        button.onclick=()=>{
          if(pending)return;
          selectCity(place);$("more").click();$("forecast").focus();$("place").onchange();
        };
        return button;
      }));
    },"正在搜索城市…");
  };
  $("demo").onclick=()=>{
    resetRequest();
    state={...F.fresh(),interest:state.interest};snapshot=false;
    render();saveLocal();notice("已载入厦门虚构示例。");
  };
  for(const [id,field] of [["pref","preference"],["mode","mode"]]) {
    for(const b of $(id).querySelectorAll("button"))b.onclick=()=>{
      state[field]=b.dataset.key;text();saveLocal();
    };
  }
  $("interest").oninput=e=>{state.interest=e.target.value.replace(/[\u0000-\u001f]/g," ");text();saveLocal();};
  $("hour").oninput=e=>{state.hour=Number(e.target.value);inspect(true);saveLocal();};
  $("chart").onclick=e=>{
    const b=$("chart").getBoundingClientRect();
    state.hour=Math.min(23,Math.max(0,Math.round(((e.clientX-b.left)*954/b.width-62)/36)));
    inspect();saveLocal();
  };
  $("copy").onclick=async()=>{
    const field=$("output");
    try {
      await navigator.clipboard.writeText(field.value);
      write("copyInfo","已复制到剪贴板。");
    }catch{
      field.focus();field.select();
      write("copyInfo","已选中文本，请使用系统复制操作。");
    }
  };
  $("save").onclick=()=>{
    const data=F.validate(state);
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    const save=document.createElement("a");
    save.href=url;save.download="outside-"+normalized.days[state.index].date+".json";
    document.body.append(save);save.click();save.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    notice("已请求下载本页手帐，内含目的地和兴趣文本。请自行保管。");
  };
  $("load").onclick=()=>$("file").click();
  $("file").onchange=async e=>{
    const file=e.target.files[0];e.target.value="";
    if(!file)return;
    if(file.size>150000)return notice("存档超过 150 KB，未替换当前手帐。");
    try {
      const next=F.validate(JSON.parse(await file.text()));
      resetRequest();state=next;snapshot=true;render();saveLocal();
      notice("已恢复存档。联网预报为查询时的快照，不会自动更新。");
    } catch {notice("无法识别此存档，已保留原手帐。");}
  };
  try {
    const raw=localStorage.getItem(key);
    if(raw) {state=F.validate(JSON.parse(raw));snapshot=true;write("persist","已恢复本浏览器的手帐");}
  } catch {notice("无法恢复浏览器暂存，已载入离线示例。");}
  render();
})();
