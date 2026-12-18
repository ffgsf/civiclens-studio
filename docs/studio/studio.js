(function(){
  "use strict";
  const J=window.JingXu,$=id=>document.getElementById(id);
  const paths={
    grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    frames:"M3 3h18v18H3zM3 8h18M3 16h18M8 3v5m8-5v5m-8 8v5m8-5v5",
    help:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3h.01",
    folder:"M3 5h7l2 3h9v12H3zM3 11h18",
    download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    upload:"M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5",
    script:"M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h6",
    cut:"M7 8a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0 14a3 3 0 1 1 0-6 3 3 0 0 1 0 6ZM9 7l11 12M9 17 20 5",
    preview:"M2.5 4.5h19v15h-19zM10 9l5 3-5 3z",
    play:"M7 4 20 12 7 20Z",pause:"M6 5h3v14H6zM15 5h3v14h-3z",
    prev:"M5 5h1v14H5zM19 5 8 12l11 7z",next:"M19 5h-1v14h1zM5 5l11 7-11 7z",
    repeat:"M4 10V8q0-3 3-3h12l-3-3m3 3-3 3m4 6v2q0 3-3 3H5l3 3m-3-3 3-3",
    timeline:"M3 5h18M3 10h6v9H3zM12 10h9v9h-9zM6 3v2m6-2v2m6-2v2",
    undo:"M8 5 3 10l5 5m-5-5h11q6 0 6 6v3",
    list:"M3 5h3v3H3zM10 6.5h11M3 11h3v3H3zM10 12.5h11M3 17h3v3H3zM10 18.5h11",
    add:"M12 4v16M4 12h16",close:"M5 5l14 14M5 19 19 5",up:"M5 15l7-7 7 7",down:"M5 9l7 7 7-7",
    delete:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
  };
  const icon=k=>'<svg viewBox="0 0 24 24" fill="'+(["play","pause","prev","next"].includes(k)?"currentColor":"none")+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
  document.querySelectorAll("[data-icon]").forEach(n=>n.innerHTML=icon(n.dataset.icon));
  const escape=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const options=(list,x)=>list.map(v=>"<option"+(v===x?" selected":"")+">"+escape(v)+"</option>").join("");
  const num=n=>String(n+1).padStart(2,"0");
  const colors=["#ccece6","#cfe2f6","#fbe6ca","#d8e6d3","#e4dff4","#f5dbd2"];
  const AUTO="jingxu.1.auto",SAVES="jingxu.1.saves";
  const example=()=>({...J.EXAMPLE,format:"JingXu/1",shots:J.make(J.EXAMPLE),position:0});
  let p=example(),timing=J.times(p.shots),active=-1,stack=[],edit=null;
  let playing=false,loop=false,frame=0,anchor=0,token=0;
  let mediaURL="",kind="",audioPeaks=null,lastToast,timer;
  const movie=$("movie");
  function message(s){
    if($("modal").open){$("issue").textContent=s;return}
    clearTimeout(lastToast);$("toast").textContent=s;$("toast").hidden=false;
    lastToast=setTimeout(()=>$("toast").hidden=true,3200);
  }
  // 自动草稿和命名存档使用两个键。任何时候都不把本地媒体 URL 持久化。
  function persist(){
    clearTimeout(timer);
    try{
      const data=J.validate(p);
      localStorage.setItem(AUTO,JSON.stringify(data));
      $("persist").textContent="已自动保存到此浏览器";
    }catch(e){
      $("persist").textContent=p.shots.some(s=>!s.text.trim())||!p.title.trim()?"补全主题和字幕后自动保存":"未能自动保存，请导出 JSON";
    }
  }
  function saveSoon(){clearTimeout(timer);timer=setTimeout(persist,350)}
  function record(){
    stack.push(JSON.stringify(p));if(stack.length>30)stack.shift();
    $("undo").disabled=false;
  }
  function beforeEdit(e){
    if(e.target!==edit){record();edit=e.target}
  }
  document.addEventListener("focusout",()=>edit=null);
  const labels=()=>{ $("chars").textContent=p.script.length+" / 5000";$("speedVal").textContent=p.speed+" 字/秒" };
  function drawList(){
    $("shots").innerHTML=p.shots.map((s,i)=>{
      const btn=(k,label,disabled=false)=>'<button class="round" data-act="'+k+'" title="'+label+'" aria-label="'+label+'" '+(disabled?"disabled":"")+'>'+icon(k)+'</button>';
      return '<article class="shot" data-i="'+i+'">'+
        '<button class="jump" data-act="jump" title="跳至这个镜头"><strong>'+num(i)+'</strong><small></small></button>'+
        '<div class="meta"><select data-field="type" aria-label="第 '+(i+1)+' 镜景别">'+options(J.TYPES,s.type)+'</select>'+
        '<div class="dur"><input type="number" data-field="duration" min=".5" max="90" step=".1" aria-label="第 '+(i+1)+' 镜秒数" value="'+(s.duration/10).toFixed(1)+'">秒</div></div>'+
        '<div class="copytext"><div class="row">配音与字幕<button class="link" data-act="estimate">估算时长</button></div>'+
        '<textarea aria-label="第 '+(i+1)+' 镜配音与字幕" data-field="text" maxlength="128">'+escape(s.text)+'</textarea></div>'+
        '<div class="copytext"><div class="row">画面提示词<button class="link" data-act="regen">刷新提示词</button></div>'+
        '<textarea aria-label="第 '+(i+1)+' 镜提示词" data-field="prompt" maxlength="640">'+escape(s.prompt)+'</textarea></div>'+
        '<div class="move">'+btn("up","上移",i===0)+btn("down","下移",i===p.shots.length-1)+btn("delete","删除",p.shots.length===1)+'</div></article>';
    }).join("");
    $("append").disabled=p.shots.length>=J.limit;
  }
  function drawTimeline(){
    timing=J.times(p.shots);
    const total=timing.total;
    $("trackBody").style.minWidth=Math.min(15000,Math.max(p.shots.length*94,total/Math.min(...p.shots.map(s=>s.duration))*64))+"px";
    $("clips").innerHTML=p.shots.map((s,i)=>'<button class="clip" style="--color:'+colors[J.TYPES.indexOf(s.type)]+';flex:'+s.duration+' 0 0" title="'+escape(s.text)+'" data-i="'+i+'"><strong>'+num(i)+" "+s.type+'</strong><span>'+(s.duration/10).toFixed(1)+" 秒</span></button>").join("");
    const count=$("trackBody").clientWidth<500?4:7;
    $("ticks").innerHTML=Array.from({length:count},(_,i)=>'<span>'+J.clock(total*i/(count-1))+'</span>').join("");
    $("shots").querySelectorAll(".jump small").forEach((n,i)=>n.textContent=J.clock(timing.spans[i].start));
    $("counts").textContent=p.shots.length+" 个镜头";
    $("length").textContent="共 "+(total/10).toFixed(1)+" 秒";
    $("scrub").max=total;
    $("total").textContent="/ "+J.clock(total);
    active=-1;drawWave();
  }
  function drawSubtitle(){
    const shot=p.shots[active];
    $("shotTag").textContent=num(active)+"  /  "+shot.type;
    $("subtitle").textContent=J.caption(shot.text);
    $("subtitle").classList.toggle("long",Array.from(shot.text).length>38);
  }
  function paint(t){
    p.position=Math.max(0,Math.min(timing.total,Math.floor(t)));
    const i=J.locate(timing.spans,p.position).i;
    if(i!==active){
      if(active>=0)for(const id of ["clips","shots"])$(id).children[active]?.classList.remove("current");
      active=i;drawSubtitle();
      for(const id of ["clips","shots"]){
        const n=$(id).children[i];n.classList.add("current");
      }
      if(playing){
        const clip=$("clips").children[i],box=$("trackBody").parentNode;
        if(clip.offsetLeft<box.scrollLeft||clip.offsetLeft+clip.offsetWidth>box.scrollLeft+box.clientWidth)
          box.scrollLeft=Math.max(0,clip.offsetLeft-40);
      }
    }
    $("current").textContent=J.clock(p.position);$("scrub").value=p.position;
    $("needle").style.left="clamp(1px,"+(100*p.position/timing.total)+"%,calc(100% - 1px))";
  }
  function timedMedia(){return (kind==="video"||kind==="audio")&&Number.isFinite(movie.duration)&&movie.duration>0}
  function syncVideo(){if(timedMedia())movie.currentTime=Math.min(p.position/10,movie.duration)}
  function seek(t){paint(t);syncVideo();saveSoon()}
  function playState(value){
    playing=value;$("play").innerHTML=icon(value?"pause":"play");$("play").setAttribute("aria-label",value?"暂停":"播放预览");
  }
  function stop(){
    token++;cancelAnimationFrame(frame);movie.pause();
    if(playing){playState(false);saveSoon()}
  }
  // 有音视频时使用播放器时钟。只有插画或媒体已结束时，使用单调时钟继续跑字幕。
  function step(now){
    if(!playing)return;
    const t=timedMedia()&&!movie.ended&&!movie.paused?movie.currentTime*10:(now-anchor)/100;
    paint(t);
    if(p.position>=timing.total){stop();if(loop)start();return}
    frame=requestAnimationFrame(step);
  }
  async function start(){
    if(playing)return;
    if(p.position>=timing.total)seek(0);
    playState(true);const id=++token;
    if(timedMedia()&&p.position/10<movie.duration){
      syncVideo();
      try{await movie.play()}catch(e){if(id===token){stop();message("素材无法播放，移除后可继续字幕预览。")}return}
    }
    if(token!==id)return;
    anchor=performance.now()-p.position*100;frame=requestAnimationFrame(step);
  }
  movie.onended=()=>{anchor=performance.now()-movie.duration*100};
  function jump(i){stop();seek(timing.spans[Math.max(0,Math.min(timing.spans.length-1,i))].start)}
  function rebuild(index){
    drawList();drawTimeline();
    seek(index===undefined?p.position:timing.spans[index].start);
    persist();
  }
  function render(){
    for(const id of ["title","script","speed","style","ratio"])$(id).value=p[id];
    $("stage").className="stage "+(p.ratio==="9:16"?"portrait":p.ratio==="1:1"?"square":"");
    labels();rebuild();
  }
  $("style").innerHTML=options(J.STYLES,p.style);
  $("play").onclick=()=>playing?stop():start();
  $("previous").onclick=()=>jump(active-1);
  $("next").onclick=()=>jump(active+1);
  $("repeat").onclick=()=>{loop=!loop;$("repeat").setAttribute("aria-pressed",String(loop))};
  $("cc").onclick=()=>{$("subtitle").hidden=!$("subtitle").hidden;$("cc").setAttribute("aria-pressed",String(!$("subtitle").hidden))};
  $("scrub").oninput=e=>{stop();seek(+e.target.value)};
  $("clips").onclick=e=>{const b=e.target.closest("[data-i]");if(b)jump(+b.dataset.i)};
  document.addEventListener("keydown",e=>{
    if(e.code==="Space"&&!e.repeat&&!$("modal").open&&e.target===document.body){e.preventDefault();$("play").click()}
  });
  for(const id of ["title","script","style","speed","ratio"])$(id).oninput=e=>{
    beforeEdit(e);p[id]=id==="speed"?+e.target.value:e.target.value;labels();
    if(id==="ratio")$("stage").className="stage "+(p.ratio==="9:16"?"portrait":p.ratio==="1:1"?"square":"");
    saveSoon();
  };
  $("split").onclick=()=>{
    if(!p.title.trim())return message("请先填写主题。");
    try{
      const shots=J.make(p);stop();record();p.shots=shots;rebuild(0);
      message("已生成 "+shots.length+" 个镜头。点击时间线可定位。");
    }catch(e){message(e.message)}
  };
  $("example").onclick=()=>{stop();record();removeMedia();p=example();render();message("已载入示例，可撤销。")};
  $("undo").onclick=()=>{
    if(stack.length){stop();p=JSON.parse(stack.pop());$("undo").disabled=!stack.length;render()}
  };
  $("append").onclick=()=>{
    if(p.shots.length>=J.limit)return;
    stop();record();p.shots.push({type:"中景",text:"请填写新镜头的旁白",prompt:"",duration:30});rebuild(p.shots.length-1);
    const field=$("shots").lastElementChild.querySelector("[data-field=text]");field.focus();field.select();
  };
  $("shots").oninput=e=>{
    const field=e.target.dataset.field;
    if(!field||field==="duration")return;
    const i=+e.target.closest(".shot").dataset.i;
    stop();beforeEdit(e);p.shots[i][field]=e.target.value;
    if(field==="type")drawTimeline();
    $("clips").children[i].title=p.shots[i].text;
    if(i!==active)seek(timing.spans[i].start);else drawSubtitle();
    saveSoon();
  };
  $("shots").onchange=e=>{
    if(e.target.dataset.field!=="duration")return;
    const i=+e.target.closest(".shot").dataset.i,shot=p.shots[i];
    if(!e.target.value){e.target.value=(shot.duration/10).toFixed(1);return}
    stop();record();shot.duration=Math.max(5,Math.min(900,Math.round(+e.target.value*10)));
    e.target.value=(shot.duration/10).toFixed(1);drawTimeline();seek(timing.spans[i].start);
  };
  $("shots").onclick=e=>{
    const b=e.target.closest("[data-act]");if(!b)return;
    const action=b.dataset.act;
    let i=+b.closest(".shot").dataset.i;
    if(action==="jump"){jump(i);$("stage").scrollIntoView({block:"center",behavior:"smooth"});return}
    stop();record();const shot=p.shots[i];
    if(action==="estimate")shot.duration=J.units(shot.text,p.speed);
    if(action==="regen")shot.prompt=J.suggest(p.title,p.style,shot.type,shot.text);
    if(action==="delete"){p.shots.splice(i,1);i=Math.min(i,p.shots.length-1)}
    if(action==="up"||action==="down"){const j=i+(action==="up"?-1:1);[p.shots[i],p.shots[j]]=[p.shots[j],p.shots[i]];i=j}
    rebuild(i);
  };

  function drawWave(){
    $("wave").hidden=!audioPeaks;
    if(!audioPeaks)return;
    const canvas=$("wave"),ctx=canvas.getContext("2d");
    const w=canvas.width=Math.min(4096,Math.max(480,$("trackBody").clientWidth)),h=canvas.height=60;
    ctx.fillStyle="#269482";
    for(let x=0;x<w;x+=2){
      const j=Math.floor(x*timing.total/10/w/audioPeaks.duration*audioPeaks.data.length);
      if(j>=audioPeaks.data.length)break;
      const amp=Math.max(1,Math.min(h/2,audioPeaks.data[j]*h*.48));
      ctx.fillRect(x,h/2-amp,1.5,amp*2);
    }
  }
  // 抽取第一声道的峰值用于预览。异步解码结束时先检查用户是否已切换文件。
  async function waveform(file,url){
    if(!window.AudioContext||file.size>20*1024*1024||movie.duration>300)return;
    let ac;
    try{
      ac=new AudioContext();
      const audio=await ac.decodeAudioData(await file.arrayBuffer());
      if(url!==mediaURL)return;
      const samples=audio.getChannelData(0),data=new Float32Array(4096),step=samples.length/data.length;
      for(let k=0;k<data.length;k++){
        for(let i=Math.floor(k*step);i<Math.min(samples.length,(k+1)*step);i+=Math.ceil(step/150))
          data[k]=Math.max(data[k],Math.abs(samples[i]));
      }
      audioPeaks={data,duration:audio.duration};drawWave();
    }catch(e){/* 波形解码失败时仍然允许浏览器播放素材。 */}
    finally{if(ac)ac.close().catch(()=>{})}
  }
  function removeMedia(){
    stop();movie.onloadedmetadata=movie.onerror=$("photo").onerror=null;
    movie.removeAttribute("src");movie.load();$("photo").removeAttribute("src");
    movie.hidden=$("photo").hidden=$("clearMedia").hidden=true;
    $("art").hidden=false;$("medium").textContent="示例插画";
    $("mediaInfo").textContent="示例插画用于核对字幕节奏。可选本地视频、图片或音频试配。";
    if(mediaURL)URL.revokeObjectURL(mediaURL);
    mediaURL=kind="";audioPeaks=null;drawWave();
  }
  $("clearMedia").onclick=removeMedia;
  $("loadMedia").onclick=()=>$("mediaInput").click();
  $("mediaInput").onchange=e=>{
    const file=e.target.files[0];if(!file)return;e.target.value="";
    if(!/^(audio\/|video\/|image\/(jpeg|png|webp)$)/.test(file.type))return message("请选择本地音频、视频或 JPG、PNG、WebP 图片。");
    removeMedia();seek(0);kind=file.type.split("/")[0];
    const url=mediaURL=URL.createObjectURL(file);
    $("medium").textContent={image:"本地图片",video:"本地视频",audio:"音频试配"}[kind];
    $("clearMedia").hidden=false;$("art").hidden=kind!=="audio";
    $("mediaInfo").textContent=file.name+" · 仅本次预览，读档后需重新选取";
    const failed=()=>{if(mediaURL===url){removeMedia();message("无法播放该格式，可尝试 MP4 或 MP3。")}};
    if(kind==="image"){
      $("photo").hidden=false;$("photo").onerror=failed;$("photo").src=url;
    }else{
      movie.hidden=kind!=="video";movie.onerror=failed;
      movie.onloadedmetadata=()=>{
        if(mediaURL!==url)return;
        if(!timedMedia())return failed();
        stop();syncVideo();
        $("mediaInfo").textContent=file.name+" · "+movie.duration.toFixed(1)+" 秒 · 素材结束后，字幕仍按分镜时长播放。";
        if(kind==="audio")waveform(file,url);
      };
      movie.src=url;
    }
  };
  function modal(title,html){
    stop();$("dialogTitle").textContent=title;$("dialogBody").innerHTML=html+'<div id="issue" class="issue" role="status"></div>';
    if(!$("modal").open)$("modal").showModal();
  }
  const close=()=>$("modal").close();
  $("close").onclick=close;
  $("guide").onclick=()=>modal("从旁白到成片字幕",
    '<p><b>01　拆镜</b><br>填写主题和旁白，选择风格与语速，点击生成。句末标点与换行决定分镜，长句会继续拆分。每镜时长按字数除以语速估算，标点与收尾各留 0.2 秒。</p>'+
    '<p><b>02　试配</b><br>点时间线或拖动进度条。空格可在页面空白处播放或暂停。试配视频、音频或图片时，素材从零开始并按画幅居中裁切。5 分钟、20 MB 以内的音频会尝试显示波形。</p>'+
    '<p><b>03　精修</b><br>修改分镜清单中的字幕、秒数和提示词。改完景别可点刷新提示词，改完字幕可点估算时长。重新生成会替换清单，保留最近 30 次编辑供本次撤销。</p>'+
    '<p><b>04　交付</b><br>导出 SRT 给剪辑软件，导出 CSV 给拍摄团队。JSON 能恢复分镜、脚本和进度。素材不会上传或写进存档。此工具不生成视频、配音或图像。</p>');
  function loadProject(data){
    const next=J.validate(data);stop();record();removeMedia();p=next;render();close();message("已读档。需要试配的素材请重新选择。");
  }
  function readSaves(){
    const arr=JSON.parse(localStorage.getItem(SAVES)||"[]");
    if(!Array.isArray(arr))throw Error("存档格式有误。");
    return arr;
  }
  function shelf(){
    let items=[],canSave=true;
    try{items=readSaves()}catch(e){canSave=false}
    modal("存档与读档",
      '<p class="muted">存档仅保存在当前浏览器。换设备、换网址或清空缓存前，请先导出 JSON。媒体文件需另存。</p>'+
      '<div class="saveRow"><input id="saveName" maxlength="60" aria-label="存档名称" value="'+escape(p.title)+'"><button class="solid" id="save" '+(canSave?"":"disabled")+'>新建存档</button></div>'+
      '<button id="import">'+icon("upload")+'导入 JSON 工程</button>'+
      '<p class="muted">'+(canSave?"本地存档 · "+items.length+" / 12":"当前无法读取浏览器存储，请使用 JSON 文件。")+'</p>'+
      items.map((it,i)=>'<div class="archive row"><div><strong>'+escape(it?.name)+'</strong><small>'+escape(it?.date)+'</small></div><button data-load="'+i+'">读档</button><button data-del="'+i+'" aria-label="删除存档">'+icon("delete")+'</button></div>').join(""));
    $("save").onclick=()=>{
      const name=$("saveName").value.trim();
      if(!name)return message("请填写存档名称。");
      if(items.length>=12)return message("本地最多保留 12 份，请先导出备份并删除旧存档。");
      try{
        const data=J.validate(p);
        localStorage.setItem(SAVES,JSON.stringify([{name,data,date:new Date().toLocaleString("zh-CN")},...items]));
        shelf();message("新存档已保存。");
      }catch(e){message("保存失败。请补全主题与字幕，或检查浏览器剩余空间。")}
    };
    $("import").onclick=()=>$("projectInput").click();
    $("dialogBody").querySelectorAll("[data-load]").forEach(b=>b.onclick=()=>{
      try{loadProject(items[+b.dataset.load].data)}catch(e){message(e.message)}
    });
    $("dialogBody").querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>{
      if(!b.dataset.confirm){b.dataset.confirm="1";b.textContent="确认删除";return}
      const keep=items.filter((_,i)=>i!==+b.dataset.del);
      try{localStorage.setItem(SAVES,JSON.stringify(keep));shelf()}catch(e){message("无法删除本地存档。")}
    });
  }
  $("shelf").onclick=shelf;
  $("projectInput").onchange=async e=>{
    const f=e.target.files[0];if(!f)return;e.target.value="";
    if(f.size>1024*1024)return message("工程文件应小于 1 MB。");
    try{const data=JSON.parse(await f.text());if($("modal").open)loadProject(data)}
    catch(e){message("无法读取，请使用镜序导出的 JSON 工程文件。")}
  };
  $("export").onclick=()=>{
    let data;
    try{data=J.validate(p)}catch(e){return message("请先补全主题与每个镜头的字幕。")}
    const files={
      srt:["剪辑字幕","application/x-subrip",J.srt(data.shots)],
      csv:["分镜表格","text/csv",J.csv(data.shots)],
      json:["完整工程与播放位置","application/json",JSON.stringify(data,null,2)]
    };
    modal("导出文件",'<p class="muted">以当前分镜清单为准。仅 JSON 支持读档，所有文件均不包含素材。</p>'+
      Object.entries(files).map(([ext,f])=>'<button class="wide" data-ext="'+ext+'"><strong>'+ext.toUpperCase()+'</strong> '+f[0]+icon("download")+'</button>').join(""));
    $("dialogBody").querySelectorAll("[data-ext]").forEach(b=>b.onclick=()=>{
      const ext=b.dataset.ext,[,mime,str]=files[ext];
      const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([str],{type:mime+";charset=utf-8"}));
      a.download=data.title.replace(/[/\\:*?"<>|\u0000-\u001f]/g,"_")+"."+ext;
      $("dialogBody").append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
    });
  };
  try{
    const raw=localStorage.getItem(AUTO);
    if(raw)p=J.validate(JSON.parse(raw));
  }catch(e){message("未能恢复草稿，已载入示例。")}
  window.addEventListener("pagehide",()=>{stop();persist()});
  document.addEventListener("visibilitychange",()=>{if(document.hidden){stop();persist()}});
  render();
})();
