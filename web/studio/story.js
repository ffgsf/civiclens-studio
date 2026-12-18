/* 可在浏览器和 Node 中共用。所有时长与位置都用整数，1 单位代表 0.1 秒。 */
(function(host){
  "use strict";
  const TYPES = ["远景","全景","中景","近景","特写","空镜"];
  const STYLES = ["城市纪实","产品短片","知识讲解","生活随记"];
  const WAYS = {
    "远景":"铺陈环境与空间关系，镜头缓缓推进",
    "全景":"交代主体与周边环境，稳定横移",
    "中景":"主体位于三分线，镜头跟随核心动作",
    "近景":"突出动作变化，背景保持简洁",
    "特写":"聚焦关键细节，浅景深，稳定机位",
    "空镜":"留出安静的环境与光影，固定机位收尾"
  };
  const LOOKS = ["自然晨光，低饱和胶片质感","柔和侧光，利落的轮廓与材质","清晰的分层构图，克制配色","柔暖的光影，轻微手持感"];
  const SEQUENCE = [
    ["远景","全景","近景","中景","特写","全景"],
    ["全景","特写","近景","中景","特写","近景"],
    ["中景","全景","特写","中景","近景","全景"],
    ["全景","中景","特写","近景","远景","中景"]
  ];
  const EXAMPLE = {
    title:"清晨，第一班列车", style:"城市纪实",speed:4,ratio:"16:9",
    script:"天刚亮，河面还笼着一层薄雾。\n第一班列车穿过高架桥。\n车窗映出天边的一抹橙色。\n河岸边的咖啡店升起卷帘门。\n一杯热咖啡，等着赶车的人。\n这座城市，慢慢醒了过来。"
  };
  const limit=160;
  const pad=n=>String(n).padStart(2,"0");
  function clock(units,srt=false){
    const u=Math.round(Math.max(0,units));
    return (srt||u>=36000?pad(Math.floor(u/36000))+":":"")+pad(Math.floor(u/600)%60)+":"+pad(Math.floor(u/10)%60)+(srt?",":".")+(u%10)+(srt?"00":"");
  }
  function segment(script){
    const parts=[];
    const add=raw=>{
      let arr=Array.from(raw.trim().replace(/[ \t]+/g," "));
      while(arr.length>28){
        let n=28;
        for(let i=27;i>=11;i--){
          if(/[，,、:： \-—]/.test(arr[i])){n=i+1;break}
        }
        if(arr.length-n<5)n=Math.ceil(arr.length/2)>28?28:Math.ceil(arr.length/2);
        while(n>10&&/[，。；：？！】」”,.!?]/.test(arr[n]))n--;
        parts.push(arr.splice(0,n).join("").trim());
      }
      if(arr.length)parts.push(arr.join("").trim());
    };
    const chars=Array.from(script.trim().replace(/\r\n?/g,"\n"));let buf="";
    for(let i=0;i<chars.length;i++){
      let ch=chars[i];
      if(ch==="\n"){add(buf);buf="";continue}
      buf+=ch;
      if(/[。！？!?；;]/.test(ch)||(ch==="."&&(!chars[i+1]||/\s/.test(chars[i+1])))){
        while(i+1<chars.length&&/[。！？!?…”」’"）]/.test(chars[i+1]))buf+=chars[++i];
        add(buf);buf="";
      }
    }
    add(buf);
    return parts.filter(v=>v&&/[\p{L}\p{N}]/u.test(v));
  }
  // 英文单词按两个字的发音时长估计，一串数字最多算七个字。
  function units(text,speed){
    const value=text.replace(/[a-zA-Z]+/g,"汉字").replace(/\d+/g,v=>v.slice(0,7));
    const size=(value.match(/[\p{L}\p{N}]/gu)||[]).length;
    const pause=(value.match(/[，、；。：！？,;:.!?]/g)||[]).length*.2;
    return Math.max(15,Math.min(180,Math.round((size/speed+pause+.2)*10)));
  }
  function suggest(title,style,type,text){
    return [title,style,type+"，"+WAYS[type],"画面线索「"+text+"」",LOOKS[STYLES.indexOf(style)],"保留下方字幕区，不叠加文字与标识"].join("。");
  }
  function make(p){
    const parts=segment(p.script);
    if(!parts.length)throw Error("请先输入一段可拆分的旁白。");
    if(parts.length>limit)throw Error("一次最多处理 160 个镜头，请将脚本分成两段。");
    const seq=SEQUENCE[STYLES.indexOf(p.style)];
    return parts.map((text,i)=>{
      const type=i>1&&i===parts.length-1?"空镜":seq[i%seq.length];
      return {text,type,duration:units(text,p.speed),prompt:suggest(p.title,p.style,type,text)};
    });
  }
  // 从零累加生成连续区间。存档只存时长，调序和改时长后都重算入点。
  function times(shots){
    let elapsed=0;
    const spans=shots.map((s,i)=>{
      const start=elapsed;elapsed+=s.duration;return {start,end:elapsed,i};
    });
    return {spans,total:elapsed};
  }
  function locate(spans,t){return spans.find(r=>r.end>t)||spans.at(-1)}
  function caption(text){
    const chars=Array.from(text.trim().replace(/\s+/g," ").replace(/-->/g,"→"));
    const lines=[];
    while(chars.length>18){
      let cut=18;
      for(let i=17;i>=9;i--){
        if(/[，、。；：？！,;:.!? ]/.test(chars[i])){cut=i+1;break}
      }
      if(chars.length-cut<4)cut=Math.ceil(chars.length/2);
      while(cut>6&&/[，、。；：？！,;:.!?]/.test(chars[cut]))cut--;
      lines.push(chars.splice(0,cut).join("").trim());
    }
    if(chars.length)lines.push(chars.join("").trim());
    return lines.join("\n");
  }
  function srt(shots){
    const {spans}=times(shots);
    return shots.map((s,i)=>{
      const {start,end}=spans[i];
      return (i+1)+"\r\n"+clock(start,true)+" --> "+clock(end,true)+"\r\n"+caption(s.text).replace(/\n/g,"\r\n");
    }).join("\r\n\r\n")+"\r\n";
  }
  function csv(shots){
    const {spans}=times(shots);
    const quote=v=>{
      const t=String(v);
      return '"'+(/^\s*[+=@-]/.test(t)?"'":"")+t.replace(/"/g,'""')+'"';
    };
    return "\ufeff"+[["镜号","入点","出点","时长（秒）","景别","配音与字幕","画面提示词"],...shots.map((s,i)=>[
      i+1,clock(spans[i].start),clock(spans[i].end),(s.duration/10).toFixed(1),s.type,s.text,s.prompt
    ])].map(row=>row.map(quote).join(",")).join("\r\n");
  }
  const clean=(x,n,allowEmpty=false)=>{
    if(typeof x!=="string"||x.length>n||(!allowEmpty&&!x.trim()))throw Error("文档中有空白或超长字段。");
    return x;
  };
  function validate(data){
    const fail=()=>{throw Error("请选择镜序导出的有效 JSON 工程。")};
    if(data?.format!=="JingXu/1"||!STYLES.includes(data.style)||!["16:9","9:16","1:1"].includes(data.ratio)||
       !Number.isInteger(data.speed)||data.speed<2||data.speed>7||!Array.isArray(data.shots)||
       data.shots.length<1||data.shots.length>limit)fail();
    const shots=data.shots.map(s=>{
      if(!TYPES.includes(s?.type)||!Number.isInteger(s.duration)||s.duration<5||s.duration>900)fail();
      return {text:clean(s.text,128),prompt:clean(s.prompt,640,true),type:s.type,duration:s.duration};
    });
    return {
      format:"JingXu/1",title:clean(data.title,60),script:clean(data.script,5000,true),
      style:data.style,ratio:data.ratio,speed:data.speed,shots,
      position:Math.max(0,Math.min(times(shots).total,Number.isInteger(data.position)?data.position:0))
    };
  }
  const api={TYPES,STYLES,WAYS,EXAMPLE,limit,clock,make,suggest,units,times,locate,caption,srt,csv,segment,validate};
  if(typeof module==="object"&&module.exports)module.exports=api;else host.JingXu=api;
})(globalThis);
