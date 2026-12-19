// All artwork is drawn locally, with a cached sky and shoreline behind the moving parts.
(function () {
  'use strict';
  const {W,H,PIVOT,DECK,HW,HH,clamp,position,settings,predict,boat,points} = CranePhysics;
  const {sin,cos,PI} = Math;
  const ink='#122737', yellow='#ffc559', cream='#ffedb8', mint='#87ffce';
  function create(canvas) {
    const density = Math.min(2, Math.max(1,window.devicePixelRatio||1));
    function surface(el) {
      el.width = Math.round(W*density); el.height = Math.round(H*density);
      const ctx = el.getContext('2d'); ctx.scale(el.width/W,el.height/H);
      ctx.lineJoin='round'; ctx.lineCap='round';
      return ctx;
    }
    const main=surface(canvas), cache=document.createElement('canvas');
    let g=surface(cache), state=39;
    function rand() {state=(state*16807)%2147483647;return state/2147483647}
    function fill(c,x,y,w,h) {g.fillStyle=c;g.fillRect(x,y,w,h)}
    function shape(col,p,w=0) {
      g.beginPath(); g.moveTo(p[0],p[1]);
      for (let i=2;i<p.length;i+=2) g.lineTo(p[i],p[i+1]);
      if (w) {g.strokeStyle=col;g.lineWidth=w;g.stroke()}
      else {g.fillStyle=col;g.fill()}
    }
    function dot(c,x,y,r) {
      g.beginPath(); g.arc(x,y,r,0,2*PI); g.fillStyle=c; g.fill();
    }
    function gradient(a,b,stops) {
      const grd=g.createLinearGradient(0,a,0,b);
      stops.forEach(([p,c])=>grd.addColorStop(p,c)); return grd;
    }
    function glow(x,y,r,color) {
      const light=g.createRadialGradient(x,y,0,x,y,r);
      light.addColorStop(0,color);light.addColorStop(1,color.slice(0,7)+'00');
      dot(light,x,y,r);
    }
    function text(t,x,y,color,size,align='center') {
      g.font='bold '+size+'px system-ui,"Microsoft YaHei",sans-serif';
      g.fillStyle=color;g.textAlign=align;g.fillText(t,x,y);
    }
    function skyline(x,y,s,angle) {
      const c='#344664';
      g.save();g.translate(x,y);g.scale(s,s);
      shape(c,[-25,0,-12,-57,4,-57,24,0],5);
      shape(c,[-11,-50,-5,-96,2,-96,8,-50],3);
      shape(c,[-45,-53,-4,-93,65,-53],1.5);
      shape(c,[-41,-51,66,-51,67,-55,120,-55-angle],5);
      shape(c,[100,-55-angle*.62,100,-23],1.3);
      fill(c,-36,-67,29,13);fill(c,8,-52,14,12);fill(c,97,-24,6,5);
      dot('#ff8969',-2,-98,2);g.restore();
    }
    function background() {
      fill(gradient(0,343,[[0,'#152d56'],[.37,'#40679a'],[.62,'#a884a4'],[.85,'#ff9979'],[1,'#ffcf84']]),0,0,W,347);
      for (let i=0;i<76;i++) dot('#fff9ce99',rand()*W,rand()*170,rand()*.95+.26);
      for (let k=0;k<3;k++){
        const x=[189,630,860][k], y=[105,160,83][k];
        shape('#ffe7bd',[x-4,y,x+4,y],1);shape('#ffe7bd',[x,y-5,x,y+5],1.2);
      }
      glow(713,245,201,'#ffb76c91');
      dot('#ffe9a5',713,245,47);
      glow(713,245,91,'#ffeeaa80');
      for (let i=0;i<26;i++) {
        const x=rand()*W, y=135+rand()*145,w=30+rand()*166;
        shape(i%3?'#ffbc9b55':'#ffc8a255',[x,y,x+w*.58,y-3,x+w*.71,y-8,x+w*.86,y-9,x+w*.9,y-5,x+w*1.08,y-3,x+w*1.21,y]);
      }
      fill('#ffb57f',665,268,78,4);fill('#ffb57f',681,277,78,2);
      shape('#856181',[0,214,132,254,185,247,226,262,312,245,379,287,445,263,596,302,748,284,926,238,960,217,960,345,0,345]);
      for (let i=0,x=0;x<965;i++) {
        const h=rand()*43+18+Math.max(0,cos(x/144))*40,w=rand()*34+6;
        fill('#5d5677',x,341-h,w,h);
        if (w>21) {
          fill('#5d5677',x+5,335-h,w-16,10);
          fill('#5d5677',x+10,319-h,1,22);
        }
        if (i%2) fill('#e9b398',x+2,345-h,w-6,1.4);
        for (let j=0;j<6;j++) fill('#ffdb9f88',x+rand()*w,344-h+rand()*h,3,1.65);
        x+=w+rand()*4;
      }
      skyline(293,337,.94,3);skyline(193,338,.8,30);skyline(784,338,.68,2);
      shape('#263f5a',[0,300,174,322,346,324,507,335,801,315,850,282,930,283,960,282,960,348,0,348]);
      // Beacon and red-roofed lightkeeper's house.
      shape('#f9c897',[874,300,883,221,904,221,913,300]);
      shape('#bb725c',[898,223,904,223,912,299,901,299]);
      shape('#df6553',[879,244,906,235,909,250,877,260]);
      fill(ink,889,270,7,12);fill(ink,890,232,6,7);
      fill(ink,878,199,31,23);fill('#ffe5a3',882,201,23,16);
      for (let x=888;x<904;x+=9) fill('#884550',x,199,2,20);
      shape('#963b42',[873,200,893,184,915,200]);
      shape(ink,[894,183,894,175],2);
      fill(ink,871,220,44,5);fill('#f3a577',918,277,41,19);
      shape('#8e434a',[915,278,921,264,949,264,960,278]);
      glow(893,210,45,'#ffe59bbd');
      shape('#173548',[0,315,115,318,227,336,458,334,585,340,785,319,838,289,863,294,877,283,928,293,960,285,960,348,0,348]);
      for (let x=0;x<W;x+=15) {
        const y=x>800?321+rand()*18:338+rand()*5;
        dot('#ffd289',x,y,rand()*1.8+.7);
      }
      fill(gradient(346,H,[[0,'#33768a'],[.26,'#326185'],[.65,'#174760'],[1,'#102b41']]),0,346,W,H-346);
      for(let i=0;i<195;i++) {
        const y=rand()*143+346;
        fill(i%3?'#95d4d93a':'#102f5144',rand()*W,y,rand()*48+3,rand()*2+.3);
      }
      // A close trussed support at left, with its ladder and a deck floodlight.
      shape('#0d2336',[0,0,97,0,69,139,88,428,0,428]);
      shape('#263c51',[4,0,80,0,47,139,71,408,5,408]);
      for (let i=0;i<9;i++) {
        const y=i*47;
        shape(ink,[2,y,57,y+24,2,y+47],8);
      }
      shape('#f1844b',[90,40,66,139,84,404],3);
      fill('#122334',16,0,28,418);
      for (let i=0;i<28;i++) fill('#4c5b64',17,i*15,23,3);
      shape(ink,[43,211,209,11],14);
      shape('#e18351',[50,213,204,28],2);
      shape(ink,[1,182,109,182,94,230,1,230]);
      shape('#304d62',[6,187,99,187,93,205,6,205]);
      for(let x=16;x<82;x+=19) fill('#f9bc68',x,188,13,16);
      fill('#f9984d',0,212,103,5);dot(cream,97,218,3.2);
      glow(97,218,20,'#ffb65dc9');
      fill(ink,0,402,129,65);fill('#4d5262',0,402,126,5);
      fill('#243d53',16,350,76,51);fill('#3d5565',21,353,65,4);
      for (let x=24;x<88;x+=10) fill(ink,x,365,4,32);
      fill('#c06a4b',-5,329,71,20);
      for(let x=0;x<W;x+=55) {
        shape('#182b43',[x,0,x+28,28,x+55,0],7);
        dot('#677075',x+28,30,2);
      }
      fill('#0e253a',0,0,W,5);fill('#172b42',0,26,W,14);fill('#bf7150',0,39,W,3);
      for(let x=34;x<W;x+=86) {fill('#122437',x,41,14,5);fill('#ffd28c',x+3,45,8,3);glow(x+7,46,15,'#ffb96475')}
    }
    background();g=main;

    function harbor(t) {
      g.drawImage(cache,0,0,W,H);
      shape('#ffefb428',[889,206,606,215+sin(t*.55)*73,606,243+sin(t*.55)*73,889,211]);
      for(let i=0;i<36;i++) {
        const x=707+sin(i*3.2+t*.65)*31+sin(i*11+t*1.2)*32,y=352+i*3.75;
        fill('#ffb86496',x,y,24+sin(i*3+t*3)*17,i%3+1);
      }
      for(let i=0;i<23;i++) {
        const x=105+i*79%868,y=361+i*37%121;
        shape('#7ac9d68c',[x,y,x+13,y+2*sin(i+t*2),x+35,y],1.8);
      }
      for(let k=0;k<4;k++) {
        const x=501+k*29+sin(t*.21)*51, y=167+sin(k*2.2)*16+cos(t*.3)*14, wing=4+3*sin(t*2.7-k);
        shape('#fceccb',[x-9,y-wing,x-4,y-wing*.93,x,y,x+4,y-wing,x+9,y-wing-1],1.6);
      }
    }
    function gantry(c,t,hook) {
      const x=c.x;
      g.save();g.translate(x,PIVOT);
      fill(ink,-45,-56,90,18);
      for(const dx of [-33,33]) {
        dot('#0e1b2c',dx,-47,11);dot('#697382',dx,-47,6);dot(ink,dx,-47,3);
      }
      shape('#192638',[-50,-34,50,-34,35,0,-35,0]);
      shape('#d67937',[-44,-31,44,-31,34,-5,-34,-5]);
      fill('#ffbf4c',-45,-33,90,8);
      for(let k=-30;k<=28;k+=15) shape(ink,[k,-8,k+8,-23],6);
      dot('#142437',0,-6,12);dot('#88897f',0,-6,5);
      dot('#ff562b',0,-58,5);glow(0,-58,16,'#ff6538bb');
      g.restore();
      const dx=hook.x-x,dy=hook.y-PIVOT;
      for (const side of [-1,1]) {
        shape('#11263a',[x+side*10,PIVOT-2,hook.x+side*7,hook.y],4);
        shape('#bbb1a3',[x+side*10-1,PIVOT-2,hook.x+side*7-1,hook.y],1);
      }
      g.save();g.translate(hook.x,hook.y);g.rotate(-Math.atan2(dx,dy));
      fill(ink,-13,-6,26,16);fill(yellow,-10,-4,20,7);dot(ink,0,-1,3);
      g.beginPath();g.arc(0,13,5,-PI*.5,PI*.1,true);g.lineWidth=3.5;g.strokeStyle=ink;g.stroke();
      g.restore();
    }
    function crate(x,y,n) {
      g.save();g.translate(x-HW,y-HH);
      fill('#3d2730',-2,-2,100,60);fill('#d95225',0,0,96,56);
      fill('#ff893b',2,2,92,44);fill('#ffcc6d',2,2,92,4);
      for(let dx=8;dx<94;dx+=10) {
        fill('#c54f23',dx,9,3,37);fill('#ffa640',dx+3,9,2,37);
      }
      fill('#ff9935',2,50,92,4);
      for(const dx of [1,90]) for(const dy of [1,49]) {
        fill('#efb25b',dx,dy,6,6);dot(ink,dx+3,dy+3,1.8);
      }
      fill('#ffe8ad',29,13,38,28);text('0'+n,48,34,'#6d3326',19);
      g.restore();
    }
    function vessel(x,w,t) {
      const a=-w-68,b=w+34;
      g.save();g.translate(x,DECK);
      fill('#0d2642a6',a+4,51,b-a-32,12);
      shape(ink,[a-5,3,b,3,b-14,41,b-38,57,a+16,57,a-5,26]);
      shape('#218079',[a,11,b-8,11,b-19,33,a+3,33]);
      shape('#d6553f',[a+9,39,b-22,39,b-38,51,a+17,51]);
      fill('#ffcf88',a-3,7,b-a-4,4);
      const cx=a+5;
      fill(ink,cx,-52,50,57);fill('#fdcf96',cx+4,-47,42,45);
      fill('#d55838',cx-5,-55,58,7);fill(ink,cx+7,-39,37,15);
      fill('#73afac',cx+9,-37,12,11);fill('#cce6bb',cx+25,-37,15,11);
      fill(ink,cx+23,-86,3,35);fill(ink,cx+17,-61,15,7);
      dot('#ffecb1',cx+24,-86,3);glow(cx+24,-86,14,'#ffd052a8');
      shape('#e75539',[cx+26,-81,cx+52,-77+sin(t*7)*3,cx+26,-69]);
      text('H–03',w-30,29,'#fff6c8',13);
      for(const dx of [a+32,-58,46]) {dot('#101f32',dx,27,14);dot('#477481',dx,27,7);dot('#182739',dx,27,4)}
      fill('#10343a',-w,-4,2*w,12);
      fill(mint,-w,0,2*w,5);
      for(const dx of [-w,w]) {
        fill(mint,dx-3,-15,6,19);glow(dx,-7,22,'#7bffbf9c');
      }
      shape(mint,[-9,-14,9,-14,0,-4]);
      for(let i=0;i<10;i++) {
        const xx=a-6+i*31;
        shape('#b4e3ddc2',[xx,55,xx+12,53+sin(t*6+i)*4,xx+25,56],2);
      }
      g.restore();
    }
    function render(s,t,reduced) {
      const r=settings(s), c=s.cart, p=predict(c,r);
      const held=s.stage==='aim', landed=s.stage==='result'||s.stage==='done';
      const elapsed=held ? 0 : s.t;
      const start=position(c,r), box=position(c,r,elapsed);
      const target=boat(c,r,Math.min(elapsed,p.flight));
      const n=Math.min(6,s.rounds.length+1);
      const hook={x:start.x,y:start.y-HH-42};
      if(!held) {
        const retract=clamp(elapsed*1.65,0,1);
        hook.x+=(c.x-hook.x)*retract;
        hook.y+=(PIVOT+17-hook.y)*retract;
      }
      harbor(t);
      vessel(target,r.half,t);
      gantry(c,t,hook);
      if(held) {
        for(const side of [-1,1]) shape(ink,[hook.x,hook.y+16,box.x+side*(HW-6),box.y-HH],3.5);
        if (s.lab || s.rounds.length<2) {
          for(let j=1;j<=13;j++) {
            const loc=position(c,r,p.flight*j/13);
            dot('#102d4296',loc.x,loc.y+HH,4.4);
            dot('#fffbc9',loc.x,loc.y+HH,2.9);
          }
          if (s.lab) {
            g.save();g.setLineDash([7,5]);g.strokeStyle='#fcfada';g.lineWidth=2;
            g.strokeRect(p.x-HW,DECK-HH*2,HW*2,HH*2);g.restore();
            shape(ink,[p.target-12,DECK+15,p.target,DECK+5,p.target+12,DECK+15],6);
            shape(mint,[p.target-12,DECK+15,p.target,DECK+5,p.target+12,DECK+15],3);
          }
        }
      }
      if(!landed || p.hit) crate(landed ? p.x : box.x,landed ? DECK-HH : box.y,n);
      if (s.stage==='result') {
        const dt=s.t-p.flight;
        const fx=clamp(p.x,92,W-92), y=287-(reduced ? 0 : Math.min(18,dt*46));
        if (!reduced && dt<.72) {
          g.save();g.globalAlpha=1-dt/.72;
          for(let i=0;i<22;i++) {
            const xx=p.x+(i-10)*dt*23, yy=(p.hit?375:420)-dt*(180+100*sin(i*3.5))+dt*dt*425;
            fill(p.hit ? (i%2?yellow:mint) : '#c4ffff',xx,yy,5,8);
          }
          g.restore();
        }
        fill('#112736f5',fx-88,y-34,176,48);
        const caption=p.perfect ? '正中' : p.hit ? '稳稳落地' : p.error<0 ? '偏左' : '偏右';
        const detail=s.lab || !p.hit ? '  '+Math.round(Math.abs(p.error))+' px' : '  +'+points(s).bonus;
        text(caption+detail,fx,y,p.hit?mint:cream,22);
      }
    }
    return render;
  }
  window.CraneArt={create};
})();
