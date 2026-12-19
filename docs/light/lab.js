'use strict';
(()=>{
const $=id=>document.getElementById(id);
const W=1200,H=675;
const surface=()=>Object.assign(document.createElement('canvas'),{width:W,height:H});
const screen=$('screen'), ctx=screen.getContext('2d',{willReadFrequently:true});
const bg=surface(),subject=surface(),front=surface(),temp=surface();
const layers=[bg,subject,front], tc=temp.getContext('2d',{willReadFrequently:true});
const sunset=Harbor(bg,true);
let scene=0,far=false,task=0,ready=false,revision=0,serial=0,frame=0;
const won=new Set(),scenes=[...document.querySelectorAll('.scene')],missions=[...document.querySelectorAll('[data-m]')];
const names=['定格','拖影','换焦'];
const current=()=>({scene,far,ap:+$('ap').value,sh:+$('sh').value,iso:+$('iso').value});
const choice=(nodes,n)=>nodes.forEach((btn,i)=>btn.setAttribute('aria-pressed',i===n));
const grain=new Float32Array(W*H);
for(let i=0;i<grain.length;i++)grain[i]=Math.random()+Math.random()+Math.random()-1.5;
function plane(c){
 // 海上邮航的模型水上飞机。世界与主体分层，快门只作用于运动层。
 c.save();c.translate(421,321);c.rotate(-.09);c.scale(1.13,1.13);
 c.lineJoin='round';c.lineCap='round';
 const shape=(path,fill,stroke,w=3)=>{
   const p=new Path2D(path);
   if(fill){c.fillStyle=fill;c.fill(p)}
   if(stroke){c.lineWidth=w;c.strokeStyle=stroke;c.stroke(p)}
 };
 const red='#db492d',dark='#193a49',light='#ffefcd',sun='#ffb83b';
 shape('M-173 -16l-36 -68q-4 -9 10 -10h17q9 0 16 10l48 67Z',red,dark);
 shape('M-195 -53l-7 -17h24l13 17Z',light);
 shape('M-109 11l31 58m31 -55l-7 54m111 -54l38 51M81 8l-7 59',null,dark,6);
 shape('M-119 64H145q-7 23 -51 23H-55q-35 0 -64 -23Z','#456271',dark);
 shape('M-117 65H144l-9 9H-94Z',sun);
 shape('M-202 -20L-54 -42l27 -30h81q16 1 35 40l55 6q17 3 17 24q0 26 -24 29H-54q-37 -3 -148 -31Z',light,dark,4);
 shape('M-200 -17L-83 -27L-52 -37H93l52 12q12 3 14 19H-46L-194 -7Z','#f87538');
 shape('M-198 -4L-39 4H160q-3 22 -29 22H-51Q-104 17 -198 -4Z',red);
 shape('M-193 -10L-249 -21Q-259 -16 -252 -9L-185 4H-149Z',sun,dark);
 shape('M-26 -65H6V-36H-47ZM13 -65H43L53 -36H13ZM51 -65Q63 -65 81 -36H61Z','#22566b',dark,2);
 shape('M-21 -60h19l-27 18h-6ZM19 -60h16L18 -48Z','#8cc1be');
 shape('M-82 -72L-48 -85H87Q102 -84 101 -75L58 -67H-81Z',sun,dark);
 shape('M-57 -64L-34 3L28 -62',null,dark,4);
 shape('M-93 -20h-39v23h39Z',light,dark,2);
 shape('M-130 -19l17 13 18 -13',null,red,2);
 shape('M115 -29L143 -26Q160 -24 160 -4Q160 22 141 26H113Z',sun,dark);
 shape('M122 -14v20m8 -19v20m8 -18v20',null,dark);
 shape('M162 -2 Q143 -97 160 -86L166 -2Q183 92 166 81Z',dark);
 shape('M157 -11Q189 0 157 9Z',red,dark);
 c.restore();
}
function loadSvg(piece){
 const image=new Image();
 image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(trainParts[0]+piece+'</svg>');
 return image.decode().then(()=>image);
}
async function setScene(n){
 const token=++revision;
 ready=false;$('shoot').disabled=true;
 let images;
 if(n){
   try{images=await Promise.all(trainParts.slice(1).map(loadSvg))}
   catch{if(token===revision){setScene(0);$('feedback').textContent='列车插画暂时打不开，已切回港口。'}return}
 }
 if(token!==revision)return;
 scene=n;
 layers.forEach(layer=>{const c=layer.getContext('2d');c.save();c.resetTransform();c.clearRect(0,0,W,H);c.restore()});
 if(n)images.forEach((image,i)=>{const c=layers[i].getContext('2d');c.save();c.resetTransform();c.drawImage(image,0,0);c.restore()});
 else{sunset.world(3,false);plane(subject.getContext('2d'))}
 choice(scenes,n);
 const config=Camera.scenes[n];
 $('near').textContent=config.near;$('far').textContent=config.far;
 document.querySelector('.lead p').textContent=n?'试着拍清车窗，再看看慢快门怎样改变列车的轮廓。':'试着拍清一架小飞机，再看看慢快门留下的拖影。';
 ready=true;update();
}
function soften(source,diameter,alpha){
 const radius=Math.round(diameter*.45);
 if(radius<1)return source;
 tc.clearRect(0,0,W,H);tc.drawImage(source,0,0);
 if(alpha)StackBlur.canvasRGBA(temp,0,0,W,H,radius);
 else StackBlur.canvasRGB(temp,0,0,W,H,radius);
 return temp;
}
const moving=surface(),mc=moving.getContext('2d');
function paint(calc){
 const {factor,blur,trail,gain}=calc;
 ctx.drawImage(soften(bg,far?0:blur,false),0,0);
 // 加法混合等权采样，保证不透明区的亮度不随快门改变。
 const model=soften(subject,far?blur:0,true);
 const samples=Math.min(64,Math.max(1,Math.ceil(trail/2)));
 const span=Math.min(210,trail);
 mc.clearRect(0,0,W,H);mc.globalCompositeOperation='lighter';mc.globalAlpha=1/samples;
 for(let i=0;i<samples;i++)mc.drawImage(model,span*((i+.5)/samples-.5),0);
 ctx.drawImage(moving,0,0);
 if(scene)ctx.drawImage(front,0,0);
 const img=ctx.getImageData(0,0,W,H),data=img.data;
 const mult=Math.pow(factor,1/2.2),noise=1.2*Math.sqrt(gain/100)*Math.min(1,mult);
 for(let i=0,j=0;i<data.length;i+=4){
   const n=grain[j++]*noise;
   data[i]=data[i]*mult+n;data[i+1]=data[i+1]*mult+n;data[i+2]=data[i+2]*mult+n;
 }
 ctx.putImageData(img,0,0);
}
function caption(v){return 'f/'+v.aperture+'    1/'+v.denom+' s    ISO '+v.gain}
function update(){
 if(!ready)return;
 const config=Camera.scenes[scene],calc=Camera.calculate(current());
 const {stops,nearLimitM,farLimitM}=calc;
 const [x,y]=config.points[+far];
 $('focusBox').style.left=x+'%';$('focusBox').style.top=y+'%';
 choice([$('near'),$('far')],+far);
 for(const [key,val] of Object.entries({ap:'f/'+calc.aperture,sh:'1/'+calc.denom+' s',iso:calc.gain})){
   $(key+'Value').textContent=val;$(key).setAttribute('aria-valuetext',val);
 }
 $('level').textContent=Math.abs(stops)<=.35?'亮度适中':stops>0?'画面偏亮':'画面偏暗';
 $('ev').textContent=(Math.abs(stops)<.05?'0.0':(stops>0?'+':'')+stops.toFixed(1))+' EV';
 $('needle').style.left=Math.min(100,Math.max(0,50+stops*50/3))+'%';
 $('facts').textContent='景深约 '+nearLimitM.toFixed(2)+' – '+(farLimitM===null?'∞':farLimitM.toFixed(2))+' 米　·　主体拖影约 '+calc.trail.toFixed(1)+' 像素';
 screen.setAttribute('aria-label',config.name+'，对焦'+(far?config.far:config.near)+'，'+caption(calc)+'，'+$('level').textContent);
 $('brief').textContent=['拍清'+config.near+'。对焦主体，快门用 1/1000 秒或更快。','让'+config.near+'留下拖影。对焦主体，快门用 1/30 秒或更慢。','让'+config.far+'清晰，近处虚化。对焦远处，光圈开到 f/2.8 或更大。'][task]+' 亮度保持在 ±0.35 EV 以内。';
 $('feedback').textContent=Camera.tip(task,far,calc)||'参数合适，点「拍一张」完成挑战。';
 $('shoot').disabled=false;
 cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>paint(calc));
}
function take(){
 if(!ready)return;
 const calc=Camera.calculate(current()),config=Camera.scenes[scene];
 cancelAnimationFrame(frame);paint(calc);
 const id=++serial,name=config.name+' · '+(far?config.far:config.near);
 const image=surface(),ic=image.getContext('2d');ic.drawImage(screen,0,0);
 image.setAttribute('aria-label',name);
 const fig=document.createElement('figure'),legend=document.createElement('figcaption'),save=document.createElement('button');
 const info=document.createElement('span');info.textContent=name+'　'+caption(calc);save.textContent='下载明信片';
 save.onclick=()=>{
   const card=surface();card.width=W+72;card.height=H+137;
   const c=card.getContext('2d');c.fillStyle='#fffaf0';c.fillRect(0,0,card.width,card.height);c.drawImage(image,36,36);
   c.fillStyle='#163f3c';c.font='bold 31px serif';c.fillText('澄见  /  '+name,36,H+99);
   c.font='25px monospace';c.textAlign='right';c.fillText(caption(calc),W+36,H+99);
   const link=document.createElement('a');link.download='澄见-'+config.name+'-'+id+'.png';link.href=card.toDataURL('image/png');link.click();
 };
 legend.append(info,save);fig.append(image,legend);$('photos').prepend(fig);
 if($('photos').childElementCount>2)$('photos').lastElementChild.remove();
 $('album').hidden=false;
 const tip=Camera.tip(task,far,calc);
 if(!tip){
   won.add(task);missions[task].textContent='✓　'+names[task];
   $('progress').textContent='本次完成 '+won.size+' / 3';
 }
 $('feedback').textContent=tip?'已拍下。'+tip:won.size===3?'三关都完成了！在下面挑一张，做成明信片。':'「'+names[task]+'」完成！换个挑战试试。';
 $('jump').hidden=false;$('jump').textContent='已拍 '+serial+' 张 · 看底片 ↓';
 if(screen.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)screen.animate([{opacity:.25},{opacity:1}],240);
}
scenes.forEach((button,i)=>button.onclick=()=>setScene(i));
missions.forEach((button,i)=>button.onclick=()=>{task=i;choice(missions,i);update()});
for(const key of ['ap','sh','iso'])$(key).oninput=update;
$('near').onclick=()=>{far=false;update()};
$('far').onclick=()=>{far=true;update()};
$('grid').onclick=()=>{$('thirds').hidden=!$('thirds').hidden;$('grid').setAttribute('aria-pressed',!$('thirds').hidden)};
$('balance').onclick=()=>{
 $('iso').value=Camera.calculate(current()).nearest;update();
 const stops=Camera.calculate(current()).stops;
 if(Math.abs(stops)>.35)$('feedback').textContent=stops>0?'ISO 已到 100，仍偏亮。试试更快的快门或更小的光圈。':'ISO 已到 6400，仍偏暗。试试更慢的快门或更大的光圈。';
};
$('reset').onclick=()=>{far=false;for(const key of ['ap','sh','iso'])$(key).value=$(key).defaultValue;update()};
$('shoot').onclick=take;
$('clear').onclick=()=>{$('photos').replaceChildren();$('album').hidden=true;$('jump').hidden=true;$('shoot').focus()};
setScene(0);
})();
