'use strict';
function Harbor(canvas, photo=false){
  const c=canvas.getContext('2d');
  const tau=2*Math.PI,{sin,cos}=Math;
  let W,H,horizon,mobile;
  const wrap=(v,m)=>((v%m)+m)%m;
  const xAt=(lane,z)=>W*(.5+(lane-2)*(.055+.136*z));
  const yAt=z=>horizon+12+(H*.84-horizon-12)*z;
  const laneAt=px=>(px/canvas.clientWidth-.5)/.191+2;
  function size(){
    const w=photo?canvas.width:canvas.clientWidth,h=photo?canvas.height:canvas.clientHeight;
    mobile=w/h<1.38;H=mobile?650:550;W=H*w/h;horizon=mobile?274:205;
    const scale=photo?1:Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
    c.lineCap='round';c.lineJoin='round';
  }
  function path(color,p,width=0){
    c.beginPath();c.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
    if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke()}
    else{c.closePath();c.fillStyle=color;c.fill()}
  }
  function rect(color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h)}
  function dot(color,x,y,r,b=r){
    c.fillStyle=color;c.beginPath();c.ellipse(x,y,r,b,0,0,tau);c.fill();
  }
  function glow(x,y,r,color){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,'rgba(255,208,111,0)');dot(g,x,y,r);
  }
  function gradient(top,end,colors){
    const g=c.createLinearGradient(0,top,0,end);
    colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));return g;
  }
  function star(x,y,d){
    path('#fff7cc',[x,y-d,x+d*.22,y-d*.24,x+d*.74,y,x+d*.22,y+d*.24,x,y+d,x-d*.22,y+d*.24,x-d*.74,y,x-d*.22,y-d*.24]);
  }
  function lighthouse(x,y,t){
    c.save();c.translate(x,y);c.scale(mobile?.86:1,mobile?.86:1);
    const a=.55+.45*cos(t*.62);
    const beam=c.createLinearGradient(0,0,-365,0);beam.addColorStop(0,'#ffec9c70');beam.addColorStop(1,'#ffeeb200');
    path(beam,[0,-117,-150-220*a,-154-30*a,-150-220*a,-128+43*a]);
    path('#102e40',[-122,1,-88,-14,-55,-17,-35,-32,-2,-35,28,-26,40,-20,51,-22,84,-10,140,2]);
    path('#285069',[-95,-9,-52,-25,-30,-28,-48,-15]);
    path('#fff3cb',[-21,-25,-12,-100,12,-100,21,-25]);
    path('#dc634d',[-13,-95,13,-95,16,-75,-16,-75]);
    path('#dc634d',[-18,-55,18,-55,21,-33,-21,-33]);
    path('#1b374764',[3,-100,12,-100,21,-25,10,-25]);rect('#193944',-3,-70,6,10);
    rect('#163245',-19,-105,38,7);rect('#163245',-14,-131,28,27);
    rect('#ffcd6f',-11,-128,22,20);rect('#fff6c4',-8,-128,12,20);
    path('#ef7049',[-19,-130,0,-145,19,-130]);path('#173849',[0,-142,0,-154],3);
    rect('#153242',-22,-111,44,2);
    for(let i=-20;i<22;i+=8)rect('#153242',i,-111,1.5,9);
    rect('#ebcda0',22,-43,37,22);path('#b84d43',[18,-42,36,-57,64,-42]);
    for(let i=0;i<3;i++)rect('#fff8b6',27+i*10,-39,5,8);
    glow(0,-118,48+5*cos(t*.62),'#ffcc54c9');dot('#fffdda',0,-118,6);
    path('#143646',[-102,0,-62,-11,-29,-28,5,-31,15,-23,42,-26,86,-13,130,-18,173,3]);
    for(let i=0;i<22;i++)dot('#0e303e',i*11-92,1-5*sin(i*.51),14,6+i%5);
    c.restore();
  }
  function world(t,sailing){
    const h=horizon,sun=W*(mobile?.62:.61);
    rect(gradient(0,h,['#132d48','#315370','#bb7873','#ffbf72']),0,0,W,h+5);
    for(let i=0;i<55;i++){
      const x=wrap(i*71.71,W),y=(i*i*53)%Math.floor(h*.65);
      dot('#fff5cac9',x,y,.5+.7*(1+sin(i+t))*.5);
      if(i%17===2)star(x,y,3);
    }
    glow(sun,h-48,150,'#ffbb6399');
    dot('#ffe89d',sun,h-42,36);
    for(let i=0;i<17;i++){
      const x=wrap(191*i+t*(1+i%4),W+170)-100,y=h*.46+(37*i)%Math.floor(h*.46);
      dot('#ffc79449',x,y,22+3*(i%9),1.5+i%3);dot('#ffd9a836',x+37,y+4,36,1.5);
    }
    for(let i=0;i<5;i++){
      const x=sun-92+i*17-12*cos(t*.6+i),y=h-111+(i%2)*12-i*4+3*sin(t+i*.6);
      const d=4+sin(i)*2;
      path('#244055',[x-d*1.8,y-d,x-4,y-3,x,y,x+4,y-3,x+d*1.8,y-d],1.7);
    }
    for(let j=0;j<3;j++){
      const p=[0,h];
      for(let x=0;x<=W+9;x+=9){
        const d=Math.min(1,Math.abs(x-sun)/220);
        p.push(x,h+1-(38-j*11+12*sin(.024*x+j*8)+6*cos(.063*x+j)+4*sin(x*1.7))*d);
      }
      p.push(W+9,h+2);path(['#976c71','#605b6e','#31465d'][j],p);
    }
    rect(gradient(h,H,['#548e96','#286775','#13495e','#092d44']),0,h,W,H-h);
    lighthouse(W*.846,h,t);
    for(let i=0;i<65;i++){
      const z=wrap(i/65+t*.027,1),y=h+z*z*(H-h),x=sun+sin(i*8.37)*(.35+z)*56;
      dot(i%2?'#ffce8373':'#ffd78a8a',x,y,4+(.6+sin(i*.65))**2*12+z*6,.65+1.2*z);
    }
    for(let i=0;i<160;i++){
      const z=wrap(i/160+t*(sailing?.14:.029),1);
      const y=h+z*z*(H-h),x=wrap((i*151.64)+10*sin(i+t),W+50)-25;
      const len=(3+(i*7)%23)*(.5+z);
      path(i%3?'#99e5d52e':'#092c4657',[x,y,x+len*.4,y-sin(i+t)*z*2,x+len,y],.7+z*1.1);
    }
    if(photo)return;
    if(sailing){
      c.setLineDash([2,13]);
      for(let i=.5;i<4;i++)path('#c6f8e72e',[xAt(i,0),yAt(0),xAt(i,1.5),yAt(1.5)],1.7);
      c.setLineDash([]);
    }else{
      const shade=c.createLinearGradient(0,0,W*.66,0);
      shade.addColorStop(0,'#0c2a40e8');shade.addColorStop(.68,'#10304c95');shade.addColorStop(1,'#092e4400');
      rect(shade,0,0,W,H);
    }
  }
  function mail(t){
    glow(0,0,58,'#ffb72fe0');
    dot('#ffe99b60',0,18,27,4);
    c.rotate(sin(t*2)*.1);
    rect('#c3653b',-22,-14,44,32);rect('#fff9db',-21,-14,42,29);
    path('#efbc78',[-20,13,0,-2,20,13],1.8);
    path('#ffd279',[-21,-12,0,4,21,-12]);path('#ba6445',[-21,-12,0,4,21,-12],1.8);
    dot('#d85638',0,4,4.5);star(-22,-24,5+sin(t*4));star(23,-18,3);
  }
  function rock(t){
    dot('#0929398a',0,7,37,8);
    path('#111f36',[-32,6,-23,-9,-17,-11,-10,-26,7,-31,19,-16,23,-7,32,7,13,10,-8,10]);
    path('#587285',[-32,6,-23,-9,-17,-11,-10,-26,7,-31,-3,-13,-10,-9,-21,3]);
    path('#af9992',[-19,-9,-10,-26,7,-31,-7,-21]);
    path('#34495c',[7,-31,19,-16,23,-7,32,7,9,-6]);dot('#b9ede275',2,11,26+3*cos(t),2);
  }
  function boat(t,g){
    c.save();c.translate(xAt(g.x,1),yAt(1)+sin(t*2)*2);c.scale(mobile?.86:1,mobile?.86:1);
    for(let i=0;i<55;i++){
      const d=wrap(i+16*t,55);
      dot('#cefff28c',Math.sign(i%2-.5)*(24+d*.83+5*sin(i)),d*1.76-6,3+i%4,1.7);
    }
    dot('#081e3599',0,18,35,16);
    c.rotate(.045*sin(t*2)+(g.target-g.x)*.061);
    path('#112d42',[-37,3,-26,-35,0,-58,26,-35,37,3,26,40,-26,40]);
    path('#db7532',[-35,3,-26,-30,0,-54,26,-30,35,3,24,37,-24,37]);
    path('#fbbe39',[-35,3,-26,-30,0,-54,26,-30,35,3,23,27,-23,27]);
    path('#ffea98',[-32,4,-23,-29,0,-52,23,-29,32,4,21,24,-21,24,-32,4],3);
    rect('#965232',-19,-23,38,41);rect('#ffefd1',-18,-22,36,34);
    rect('#274b58',-15,-13,30,17);rect('#fff1c2',-1,-13,2,17);rect('#d95938',-21,-27,42,12);
    rect('#f98846',-19,-26,38,4);rect('#1c3348',-10,27,20,15);rect('#66868d',-9,29,18,5);
    rect('#513943',-1,-49,2,22);path('#ff6943',[0,-53,20,-49,0,-43]);
    dot('#ffe9a5',-22,19,3);dot('#ffe9a5',22,19,3);c.restore();
  }
  function draw(g,t){
    const menu=g.mode!=='sailing',playing=g.mode!=='ready';
    world(t,!menu);
    const rows=playing?g.rows:[{at:.5,mail:3,rocks:[1]},{at:1.26,mail:4,rocks:[2]}];
    for(const r of rows.slice().reverse()){
      const progress=1-(r.at-g.time)/Voyage.duration,z=Math.max(0,progress)**1.65;
      for(const n of [r.mail,...r.rocks]){
        if(n===null)continue;
        c.save();
        const k=(.36+z*.76)*(mobile?.88:1);
        c.translate(xAt(n,z),yAt(z)+sin(t*3+n)*2);c.scale(k,k);
        if(n===r.mail)mail(t+r.at);else rock(t);c.restore();
      }
    }
    boat(t,g);
    for(const fx of g.effects){
      const f=(g.time-fx.at)/.85,x=xAt(fx.x,1),y=yAt(1)-60;
      c.save();c.globalAlpha=1-f;c.fillStyle=fx.kind==='mail'?'#ffe59b':'#ff946f';
      c.textAlign='center';c.font='bold 28px system-ui';
      c.fillText(fx.kind==='mail'?'+'+fx.points:fx.points||'碰礁',x,y-65*f);
      for(let i=0;i<8;i++)star(x+sin(5*i)*(18+46*f),y+cos(5*i)*44*f,5*(1-f));
      c.restore();
    }
  }
  size();return {draw,laneAt,size,world};
}
