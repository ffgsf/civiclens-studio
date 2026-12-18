/* 纯数据层。无 DOM、定位、网络、存储等副作用，可以直接交给 Node 测试。 */
(function (root) {
  "use strict";
  const CITIES = [
    ["厦门",24.48,118.09], ["上海",31.23,121.47], ["北京",39.90,116.41],
    ["杭州",30.27,120.15], ["苏州",31.30,120.59], ["南京",32.06,118.80],
    ["广州",23.13,113.26], ["深圳",22.54,114.06], ["成都",30.66,104.07],
    ["重庆",29.56,106.55], ["武汉",30.59,114.31], ["长沙",28.23,112.94],
    ["青岛",36.07,120.38], ["天津",39.12,117.20], ["西安",34.34,108.94],
    ["福州",26.07,119.30], ["哈尔滨",45.80,126.53], ["大理",25.61,100.27],
    ["昆明",25.04,102.71], ["三亚",18.25,109.51], ["香港",22.32,114.17],
    ["台北",25.04,121.57], ["东京",35.68,139.69], ["京都",35.01,135.77],
    ["首尔",37.57,126.98], ["曼谷",13.76,100.50], ["新加坡",1.29,103.85],
    ["悉尼",-33.87,151.21], ["巴黎",48.86,2.35], ["伦敦",51.51,-0.13],
    ["柏林",52.52,13.40], ["纽约",40.71,-74.01], ["洛杉矶",34.05,-118.24],
    ["温哥华",49.28,-123.12]
  ].map(([name,lat,lon])=>({name,lat,lon,region:""}));
  const ATTRIBUTION = "预报数据由 Open-Meteo 提供 https://open-meteo.com/ ，城市搜索基于 GeoNames https://www.geonames.org/ 。数据按 CC BY 4.0 使用 https://creativecommons.org/licenses/by/4.0/ 。本工具对数据做了中文转述、取整和时段筛选。";
  const DEMO = "厦门虚构示例，仅演示功能，不能用于安排实际行程。";
  const HOURLY = ["temperature_2m","precipitation_probability","wind_speed_10m","cloud_cover","weather_code"];
  const DAILY = ["weather_code","temperature_2m_min","temperature_2m_max","precipitation_probability_max","sunrise","sunset"];
  const pad=n=>String(n).padStart(2,"0");
  const clock=n=>pad(Math.floor(n/60))+":"+pad(n%60);
  const dateOf=ms=>new Date(ms).toISOString().slice(0,10);
  const inRange=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
  const textOK=(v,max)=>typeof v==="string" && v.length<=max && !/[\u0000-\u001f]/.test(v);
  const check=value=>{if(!value)throw Error("数据结构不完整，未替换当前手帐。")};
  function city(raw) {
    check(raw && textOK(raw.name,70) && raw.name.trim() && textOK(raw.region,120)
      && inRange(raw.lat,-90,90) && inRange(raw.lon,-180,180));
    return {name:raw.name.trim(),lat:raw.lat,lon:raw.lon,region:raw.region};
  }
  function forecastURL(c){
    const {lat,lon}=city(c);
    return "https://api.open-meteo.com/v1/forecast?"+new URLSearchParams({
      latitude:lat.toFixed(4),longitude:lon.toFixed(4),forecast_days:"7",timezone:"auto",
      hourly:HOURLY.join(","),daily:DAILY.join(","),wind_speed_unit:"kmh",temperature_unit:"celsius"
    });
  }
  function searchURL(name){
    const q=name.trim();
    if(!textOK(q,60)||q.length<2)throw Error("请输入 2 至 60 个字符的城市名。");
    return "https://geocoding-api.open-meteo.com/v1/search?"+new URLSearchParams({
      name:q,count:"6",language:"zh",format:"json"
    });
  }
  function locations(data){
    if(!Array.isArray(data?.results))return [];
    return data.results.slice(0,6).flatMap(r=>{
      try{
        const region=[...new Set([r.admin1,r.country].filter(v=>v&&v!==r.name))].join(" · ");
        return [city({name:r.name,lat:r.latitude,lon:r.longitude,region})];
      }catch{ return [] }
    });
  }
  function weather(code){
    if(code==null)return ["缺测","unknown"];
    if(code===0)return ["晴","sun"];
    if(code===1||code===2)return [code===1?"晴间多云":"多云","partly"];
    if(code===3)return ["阴","cloud"];
    if(code===45||code===48)return ["雾","fog"];
    if([71,73,75,77,85,86].includes(code))return ["雪","snow"];
    if([95,96,97,99].includes(code))return ["雷雨","storm"];
    if([56,57,66,67].includes(code))return ["冻雨","rain"];
    if([51,53,55,61,63,65,80,81,82].includes(code))
      return [code>=80?"阵雨":code<=55?"毛毛雨":code===65?"大雨":code===63?"中雨":"小雨","rain"];
    return ["未知","unknown"];
  }
  // 保留 null 缺测。把缺测强转成零会把未知降水误当成干燥。
  function metric(v,lo,hi){
    check(v===null||inRange(v,lo,hi));return v;
  }
  function sunTime(t,date){
    if(t==null)return null;
    check(typeof t==="string"&&t.startsWith(date+"T")&&/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(t));
    return +t.slice(11,13)*60 + +t.slice(14);
  }
  function normalize(raw){
    const d=raw?.daily,h=raw?.hourly;
    check(d&&h&&["time",...DAILY].every(k=>Array.isArray(d[k])&&d[k].length===7)
      &&["time",...HOURLY].every(k=>Array.isArray(h[k])&&h[k].length===168));
    check(textOK(raw.timezone,80)&&raw.timezone.length>0&&Number.isInteger(raw.utc_offset_seconds)
      &&inRange(raw.utc_offset_seconds,-43200,50400));
    const start=Date.parse(d.time[0]+"T00:00:00Z");
    check(Number.isFinite(start));
    const days=d.time.map((date,i)=>{
      check(date===dateOf(start+i*86400000));
      const hours=Array.from({length:24},(_,hour)=>{
        const j=i*24+hour;
        check(h.time[j]===date+"T"+pad(hour)+":00");
        return {hour,temp:metric(h.temperature_2m[j],-110,80),
          rain:metric(h.precipitation_probability[j],0,100),wind:metric(h.wind_speed_10m[j],0,600),
          cloud:metric(h.cloud_cover[j],0,100),code:metric(h.weather_code[j],0,99)};
      });
      const low=metric(d.temperature_2m_min[i],-110,80),high=metric(d.temperature_2m_max[i],-110,80);
      check(low===null||high===null||low<=high);
      return {date,low,high,rain:metric(d.precipitation_probability_max[i],0,100),
        code:metric(d.weather_code[i],0,99),rise:sunTime(d.sunrise[i],date),set:sunTime(d.sunset[i],date),hours};
    });
    return {zone:raw.timezone,offset:raw.utc_offset_seconds,days};
  }
  function localStamp(epoch,offset){
    return new Date(epoch+offset*1000).toISOString().slice(0,16).replace("T"," ");
  }
  function offsetName(offset){
    return "UTC"+(offset>=0?"+":"−")+clock(Math.round(Math.abs(offset)/60));
  }
  function period(hour){return pad(hour)+":00–"+pad(hour+1)+":00"}
  function value(n,unit=""){return n===null?"—":Math.round(n)+unit}
  // 小时降水概率对应之前的一小时。对 08–09 时段，使用 09 时概率与 08 时气温。
  function suggest(day,preference="any",notBefore=""){
    const options=[];
    if(day.rise==null||day.set==null||day.rise>=day.set)return {photo:null,walk:null};
    for(let h=5;h<=20;h++){
      if(h*60<day.rise||(h+1)*60>day.set)continue;
      if(preference==="am"&&h>=12||preference==="pm"&&h<12)continue;
      if(day.date+" "+pad(h)+":00"<notBefore)continue;
      const {temp,wind,cloud}=day.hours[h],{rain,code}=day.hours[h+1];
      if([temp,wind,rain,code].some(v=>v==null)||rain>=50||wind>26||![0,1,2,3].includes(code))continue;
      const edge=Math.min(h*60+30-day.rise,day.set-h*60-30);
      options.push({hour:h,temp,wind,rain,cloud,edge});
    }
    // 分数只表达个人偏好，既非天气概率也不是安全等级。
    const best=(list,cost)=>list.slice().sort((a,b)=>cost(a)-cost(b)||a.hour-b.hour)[0]||null;
    const photo=best(options.filter(o=>o.cloud!==null&&o.cloud<=85&&o.edge<=150),
      o=>o.edge/3+o.rain+o.wind+Math.abs(o.cloud-30)/3);
    const walk=best(options.filter(o=>o.temp>=8&&o.temp<=31),
      o=>Math.abs(o.temp-21)*3+o.rain+o.wind+(photo?.hour===o.hour?100:0));
    return {photo,walk};
  }
  function describe(slot){
    return period(slot.hour)+"，"+value(slot.temp,"°C")+"，降水概率 "+value(slot.rain,"%")+"，风速 "+value(slot.wind," km/h");
  }
  function compose({place,day,picks,interest,source,stamp,offset,snapshot},mode){
    const title=[place.name,place.region,day.date,offsetName(offset)].filter(Boolean).join(" · ");
    const intro=source==="demo"?DEMO:(snapshot?"存档快照":"查询时的预报")+"，获取时间 "+stamp+"，预报会变化。";
    const forecast=weather(day.code)[0]+"，"+value(day.low,"°C")+" 至 "+value(day.high,"°C")+"，日最高降水概率 "+value(day.rain,"%")+"。";
    const footer=source==="demo"?"":"\n"+ATTRIBUTION;
    const topic=interest.trim()||"城市街景与当地日常";
    const slots=[];
    for(const [key,label] of [["photo","拍照"],["walk","散步"]]){
      const s=picks[key];
      if(!s)continue;
      const step=slots.find(x=>x.slot.hour===s.hour);
      if(step)step.label+="和"+label;
      else slots.push({slot:s,label});
    }
    slots.sort((a,b)=>a.slot.hour-b.slot.hour);
    const itinerary=slots.map(({label,slot})=>label+" · "+describe(slot)+"。");
    if(mode==="prompt"){
      const lighting=picks.photo?("拍摄时段 "+describe(picks.photo)+"，云量 "+value(picks.photo.cloud,"%")+"。光线以现场为准。"):
        "没有匹配的拍照时段，请围绕室内自然光构思拍摄。";
      return [intro,title,forecast,lighting,"主题为「"+topic+"」。",
        "请为手机拍摄写一组 4 镜头的旅行短片分镜，每镜列出时长、景别、构图、动作和一句旁白。先交代环境，再拍细节，结尾留出环境声。不要虚构具体店名、营业时间或天气现象。另给一份室内备选方案。"].join("\n")+footer;
    }
    return [intro,title,forecast,"想去看「"+topic+"」",...itinerary,
      picks.photo?"拍摄笔记 · 先取一个有纵深的远景，再选一处近景，记录光影变化。":"拍照备选 · 室内窗景与静物。",
      picks.walk?"散步笔记 · 围绕一个街区安排短线，留出返程时间。":"散步备选 · 改为室内展览，开放时间另行确认。",
      "以上仅作计划草稿，不作为出行安全依据。"].join("\n")+footer;
  }
  // 虚构的固定样本与真实 API 走同一个转换函数，离线也能复现测试。
  function sample(){
    const hourly=Object.fromEntries(["time",...HOURLY].map(k=>[k,[]]));
    const daily=Object.fromEntries(["time",...DAILY].map(k=>[k,[]]));
    for(let i=0;i<7;i++){
      const date="2026-05-"+(11+i);
      const code=[2,0,3,63,80,1,0][i],low=[19,18,21,20,20,19,20][i],high=[26,28,27,23,25,27,29][i];
      const peak=[15,5,33,95,73,20,8][i];
      daily.time.push(date);daily.weather_code.push(code);daily.temperature_2m_min.push(low);
      daily.temperature_2m_max.push(high);daily.precipitation_probability_max.push(peak);
      daily.sunrise.push(date+"T05:"+pad(27-i));daily.sunset.push(date+"T18:"+pad(40+i));
      for(let h=0;h<24;h++){
        const wet=i===3||i===4&&h>=11&&h<=16;
        const shape=Math.max(0,1-Math.abs(h-14)/10);
        hourly.time.push(date+"T"+pad(h)+":00");
        hourly.temperature_2m.push(Math.round((low+(high-low)*shape)*10)/10);
        hourly.precipitation_probability.push(Math.round(peak*(wet?0.8+shape*.2:i===4?.18:.28+.72*shape)));
        hourly.wind_speed_10m.push(6+Math.round(shape*8)+i);
        hourly.cloud_cover.push(Math.min(100,(wet?82:i===2?68:code===0?2:21)+Math.round(shape*20)));
        hourly.weather_code.push(wet?code:i===4?2:code);
      }
    }
    return {timezone:"Asia/Shanghai",utc_offset_seconds:28800,daily,hourly};
  }
  function fresh(){
    return {format:"Outside/1",source:"demo",place:CITIES[0],fetched:0,raw:sample(),index:0,
      preference:"any",mode:"plan",interest:"",hour:8};
  }
  // 存档按字段白名单重建。示例只从内置样本恢复，读档不会发起请求。
  function validate(data){
    check(data?.format==="Outside/1"&&["demo","forecast"].includes(data.source)
      &&["any","am","pm"].includes(data.preference)&&["plan","prompt"].includes(data.mode)
      &&Number.isInteger(data.index)&&inRange(data.index,0,6)&&Number.isInteger(data.hour)
      &&inRange(data.hour,0,23)&&textOK(data.interest,140));
    let base=fresh();
    if(data.source==="forecast"){
      const clean=normalize(data.raw);
      check(Number.isSafeInteger(data.fetched)&&inRange(data.fetched,946684800000,4102444800000));
      const fields=(record,keys)=>Object.fromEntries(["time",...keys].map(k=>[k,record[k].slice()]));
      base={...base,source:"forecast",place:city(data.place),fetched:data.fetched,
        raw:{timezone:clean.zone,utc_offset_seconds:clean.offset,
          daily:fields(data.raw.daily,DAILY),hourly:fields(data.raw.hourly,HOURLY)},credit:ATTRIBUTION};
    }
    return {...base,index:data.index,hour:data.hour,interest:data.interest,mode:data.mode,preference:data.preference};
  }
  const api={CITIES,DEMO,ATTRIBUTION,clock,forecastURL,searchURL,locations,weather,normalize,
    localStamp,offsetName,period,value,suggest,describe,compose,sample,fresh,validate};
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.Outside=api;
})(globalThis);
