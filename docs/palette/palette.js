'use strict';
(() => {
  const shades = ['#142D41','#EED4AC','#6AA5B1','#B9806C','#FFF4BF'];
  const inks = ['auto','black','white'];
  const validHex = /^#[0-9a-f]{6}$/i;
  const hex = v => '#'+v.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('').toUpperCase();
  const rgb = code => code.slice(1).match(/../g).map(n=>parseInt(n,16));
  const dist = (a,b) => (a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;

  // One sample per raster pixel. Quantize for speed, then refine five centers.
  function extract(data) {
    const bins = new Map();
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<128)continue;
      const r=data[i],g=data[i+1],b=data[i+2],id=(r>>3)*1024+(g>>3)*32+(b>>3);
      if(!bins.has(id))bins.set(id,[0,0,0,0]);
      const row=bins.get(id);row[0]+=r;row[1]+=g;row[2]+=b;row[3]++;
    }
    if(!bins.size)throw Error('没有足够的不透明像素，试试另一张图片。');
    const samples=Array.from(bins.values(),([r,g,b,n])=>[r/n,g/n,b/n,n]);
    samples.sort((a,b)=>b[3]-a[3]);
    const centers=[samples[0].slice(0,3)];
    while(centers.length<Math.min(5,samples.length)){
      let best=0, point;
      for(const p of samples){
        let d=Infinity;
        for(const c of centers)d=Math.min(d,dist(c,p));
        const value=d*Math.sqrt(p[3]);
        if(value>best){best=value;point=p;}
      }
      if(!point)break;
      centers.push(point.slice(0,3));
    }
    let sums;
    for(let i=0;i<10;i++){
      sums=centers.map(()=>[0,0,0,0]);
      for(const p of samples){
        let best=Infinity,index=0;
        for(let j=0;j<centers.length;j++){
          const d=dist(centers[j],p);
          if(d<best){best=d;index=j;}
        }
        const sum=sums[index];
        for(let j=0;j<3;j++)sum[j]+=p[j]*p[3];
        sum[3]+=p[3];
      }
      let shifted=false;
      for(let j=0;j<sums.length;j++){
        const [r,g,b,n]=sums[j];if(!n)continue;
        const updated=[r/n,g/n,b/n];
        if(dist(centers[j],updated)>.01)shifted=true;
        centers[j]=updated;
      }
      if(!shifted)break;
    }
    return sums.flatMap((sum,i)=>sum[3]?[{hex:hex(centers[i]),count:sum[3]}]:[]).sort((a,b)=>b.count-a.count);
  }
  function luminance(code){
    const channels=rgb(code).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
  }
  function ratio(a,b){
    const x=luminance(a),y=luminance(b);
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  }
  function grade(n){
    const ordinary=n>=7?'AAA':n>=4.5?'AA':'未达 AA';
    const large=n>=4.5?'AAA':n>=3?'AA':'未达 AA';
    return '普通文字 '+ordinary+'　大字 '+large;
  }
  function name(code) {
    const [r,g,b]=rgb(code),m=Math.max(r,g,b),lo=Math.min(r,g,b),d=m-lo,l=(m+lo)/510;
    if(l<.065)return '近黑';
    if(l>.95)return '近白';
    if(d<17)return l<.3?'石墨灰':l>.7?'银灰':'岩灰';
    const h=((m===r?(g-b)/d:m===g?2+(b-r)/d:4+(r-g)/d)*60+360)%360;
    const names=['绯红','橘','金黄','草绿','叶绿','翠绿','青','湖蓝','靛蓝','紫','品红','玫红'];
    return (l<.3?'深':l>.7?'浅':d<80?'灰调':'')+names[Math.round(h/30)%12];
  }
  const total = rows=>rows.reduce((sum,p)=>sum+p.count,0);
  function percent(row,rows){
    const n=row.count/total(rows)*100;
    return n<.05?'<0.1%':n.toFixed(1)+'%';
  }
  function css(rows){
    return ':root {\n'+rows.map((p,i)=>'  --tone-'+(i+1)+': '+p.hex+';').join('\n')+'\n}\n';
  }
  function prompt(rows,style,focus){
    const tones=rows.map(p=>name(p.hex)+' '+p.hex+'（约 '+percent(p,rows)+'）').join('、');
    return '创作一幅'+style+'，主题为【填入主体和场景】。画面采用'+tones+'。以'+name(rows[focus].hex)+' '+rows[focus].hex+' 为视觉焦点，保留自然光影和干净留白，不在画面中印出色号或文字。';
  }
  const keys=(obj,expected)=>obj && typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===expected;
  function parse(raw){
    const a=JSON.parse(raw);
    if(!keys(a,'colors,focus,format,ink,source,style')||a.format!=='CivicPalette/1'||!['photo','demo','example'].includes(a.source)
       ||!Array.isArray(a.colors)||a.colors.length<1||a.colors.length>5
       ||!a.colors.every(c=>keys(c,'count,hex')&&typeof c.hex==='string'&&validHex.test(c.hex)&&Number.isInteger(c.count)&&c.count>0)
       ||total(a.colors)>160*160
       ||!Number.isInteger(a.focus)||a.focus<0||a.focus>=a.colors.length
       ||!Number.isInteger(a.style)||a.style<0||a.style>3
       ||!(inks.includes(a.ink)||a.colors.some(p=>p.hex===a.ink)))throw Error('不是有效的拾色色卡。');
    return a;
  }
  if(typeof module!=='undefined'&&module.exports){
    module.exports={extract,luminance,ratio,grade,name,percent,css,prompt,parse};
    return;
  }
  // Other pages can compare two hex colours without touching the photo workspace.
  globalThis.PaletteMath=Object.freeze({ratio,grade,name});
  if(typeof document==='undefined'||!document.getElementById('stripes'))return;
  const el=id=>document.getElementById(id);
  let archive, timer, serial=0, url=null;
  const preview=el('preview'), canvas=el('canvas');
  function notice(s){
    clearTimeout(timer);el('notice').textContent=s;
    timer=setTimeout(()=>{el('notice').textContent='';},3500);
  }
  async function copy(s){
    try{await navigator.clipboard.writeText(s);notice('已复制');}
    catch{
      const field=el('manual').querySelector('textarea');
      field.value=s;el('manual').showModal();field.select();
    }
  }
  function download(content,filename,type){
    const link=document.createElement('a'),href=URL.createObjectURL(new Blob([content],{type}));
    link.href=href;link.download=filename;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),1500);
  }
  function update(){
    const {colors,focus,ink}=archive,bg=colors[focus].hex;
    const black='#000000',white='#FFFFFF';
    const fg=ink==='auto'?(ratio(bg,black)>=ratio(bg,white)?black:white):ink==='black'?black:ink==='white'?white:ink;
    const n=ratio(bg,fg);
    el('typebox').style.backgroundColor=bg;el('typebox').style.color=fg;
    el('grade').textContent=grade(n);el('ratio').textContent=(Math.floor(n*100)/100).toFixed(2)+' ∶ 1';
    el('prompt').textContent=prompt(colors,el('style').value,focus);
    el('list').querySelectorAll('.color').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===focus)));
  }
  function render(){
    const rows=archive.colors;
    const ink=el('ink');
    ink.replaceChildren();
    ['自动选黑白','黑色','白色'].forEach((t,i)=>ink.add(new Option(t,inks[i])));
    for(const id of ['bands','stripes']){
      el(id).replaceChildren(...rows.map(p=>{
        const b=document.createElement('div');b.style.flexGrow=String(p.count);b.style.backgroundColor=p.hex;return b;
      }));
    }
    el('list').replaceChildren(...rows.map((p,i)=>{
      const row=document.createElement('div');row.className='tone';
      const color=document.createElement('button');color.className='color';
      const dot=document.createElement('i');dot.style.backgroundColor=p.hex;
      const share=document.createElement('small');share.textContent=percent(p,rows);
      color.append(dot,name(p.hex),share);
      color.setAttribute('aria-label','预览 '+name(p.hex)+' '+p.hex+'，占 '+share.textContent);
      color.onclick=()=>{archive.focus=i;update();};
      const button=document.createElement('button');button.className='hex';button.textContent=p.hex;
      button.setAttribute('aria-label','复制 '+p.hex);button.onclick=()=>copy(p.hex);
      row.append(color,button);ink.add(new Option(name(p.hex)+' '+p.hex,p.hex));
      return row;
    }));
    ink.value=archive.ink;
    el('style').selectedIndex=archive.style;
    el('method').textContent=archive.source==='example'?'示例比例 · 非实测':rows.length+' 色 · RGB 取样';
    ['save','copy','css','style','ink'].forEach(k=>el(k).disabled=false);
    update();
  }
  function release(){if(url){URL.revokeObjectURL(url);url=null;}}
  function present(a,src,label,dimensions){
    release();
    archive=a;preview.hidden=!src;el('stripes').hidden=!!src;
    if(src){preview.src=src;preview.alt=label;if(src.startsWith('blob:'))url=src;}
    else preview.removeAttribute('src');
    el('source').textContent=label;el('dimensions').textContent=dimensions;render();
  }
  async function load(file){
    const id=++serial;
    let src='',label='清晨，第一班列车';
    try{
      if(file){
        if(file.size>12*1024*1024)throw Error('图片超过 12 MB，请选择较小的图片。');
        const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
        const matches=(at,sig)=>sig.every((v,i)=>head[i+at]===v);
        if(!(matches(0,[255,216,255])||matches(0,[137,80,78,71,13,10,26,10])||
            (matches(0,[82,73,70,70])&&matches(8,[87,69,66,80]))))throw Error('请使用 JPG、PNG 或 WebP 图片。');
        src=URL.createObjectURL(file);label='本地图片';
      }else src='../studio/morning.svg';
      const image=new Image();
      await new Promise((resolve,reject)=>{
        image.onload=resolve;image.onerror=()=>reject(Error('未能读取图片，请重新选择。'));image.src=src;
      });
      if(id!==serial)return;
      const {naturalWidth:w,naturalHeight:h}=image;
      if(!w||!h||w*h>50000000)throw Error('请使用 5000 万像素以内的图片。');
      const scale=Math.min(1,160/Math.max(w,h)),board=document.createElement('canvas');
      board.width=Math.max(1,Math.round(w*scale));board.height=Math.max(1,Math.round(h*scale));
      let colors;
      try{
        const ctx=board.getContext('2d');
        ctx.drawImage(image,0,0,board.width,board.height);
        colors=extract(ctx.getImageData(0,0,board.width,board.height).data);
      }catch(e){
        if(file)throw e;
      }
      const source=!colors?'example':file?'photo':'demo';
      if(!colors)colors=shades.map((hex,i)=>({hex,count:[32,26,20,14,8][i]}));
      present({format:'CivicPalette/1',colors,focus:0,ink:'auto',style:0,source},src,label,w+' × '+h+' px');
    }catch(e){
      if(id===serial)notice(e instanceof DOMException?'浏览器无法取色，请换图重试。':e.message);
    }finally{if(file&&src&&src!==url)URL.revokeObjectURL(src);}
  }
  el('ink').onchange=e=>{archive.ink=e.target.value;update();};
  el('style').onchange=e=>{archive.style=e.target.selectedIndex;update();};
  el('pick').onclick=()=>el('picture').click();
  el('picture').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)load(f);};
  el('demo').onclick=()=>load();
  ['dragenter','dragover','dragleave','drop'].forEach(event=>{
    canvas.addEventListener(event,e=>{
      e.preventDefault();canvas.classList.toggle('drag',event==='dragover'||event==='dragenter');
      if(event==='drop'&&e.dataTransfer.files[0])load(e.dataTransfer.files[0]);
    });
  });
  el('save').onclick=()=>download(JSON.stringify(archive,null,2),'civiclens-palette.json','application/json');
  el('css').onclick=()=>download(css(archive.colors),'civiclens-palette.css','text/css');
  el('copy').onclick=()=>copy(el('prompt').textContent);
  el('open').onclick=()=>el('json').click();
  el('json').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    const id=++serial;
    try{
      if(file.size>8192)throw Error();
      const a=parse(await file.text());if(id!==serial)return;
      present(a,'','读档色带','已恢复色卡 · 不含图片');notice('色卡已恢复');
    }catch{if(id===serial)notice('存档格式不正确或超出 8 KB。');}
  };
  ['save','copy','css','style','ink'].forEach(k=>el(k).disabled=true);
  load();
})();
