'use strict';
// Units are seconds and lane numbers. The drawing code alone converts them to pixels.
const Voyage=(()=>{
  const seconds=60, duration=3.25, lanes=5, speed=7.6;
  const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
  function fresh(){
    return {mode:'ready',time:0,score:0,caught:0,hits:0,streak:0,bestStreak:0,
      x:2,target:2,lastLane:2,next:1.65,rows:[],effects:[]};
  }
  function schedule(g,rand){
    while(g.next<=Math.min(seconds-0.25,g.time+duration)){
      // Keep successive letters reachable, even as the intervals become shorter.
      const options=[0,1,2,3,4].filter(i=>Math.abs(g.lastLane-i)<=2);
      const mail=options[Math.floor(rand()*options.length)];
      const spare=[0,1,2,3,4].filter(i=>i!==mail);
      const rocks=[];
      for(let i=0;i<(g.next>20?2:1);i++){
        rocks.push(spare.splice(Math.floor(rand()*spare.length),1)[0]);
      }
      g.rows.push({at:g.next,mail,rocks,resolved:false});
      g.lastLane=mail;
      g.next+=1.65-g.next*.011;
    }
  }
  function start(rand=Math.random){
    const g=fresh();g.mode='sailing';schedule(g,rand);return g;
  }
  function pause(g){
    if(g.mode==='sailing')g.mode='paused';
    else if(g.mode==='paused')g.mode='sailing';
  }
  function steer(g,lane){
    if(g.mode==='sailing'&&Number.isFinite(lane))g.target=clamp(Math.round(lane),0,lanes-1);
  }
  function resolve(g,row){
    row.resolved=true;
    const near=lane=>Math.abs(g.x-lane)<=.46;
    if(near(row.mail)){
      const points=10+2*Math.min(5,g.streak);
      g.score+=points;g.caught++;g.streak++;
      g.bestStreak=Math.max(g.bestStreak,g.streak);
      g.effects.push({kind:'mail',x:g.x,at:g.time,points});
      row.mail=null;
    }else{
      g.streak=0;
      if(row.rocks.some(near)){
        const penalty=Math.min(20,g.score);
        g.score-=penalty;g.hits++;
        g.effects.push({kind:'rock',x:g.x,at:g.time,points:-penalty});
      }
    }
  }
  function tick(g,dt,rand=Math.random){
    if(g.mode!=='sailing'||!Number.isFinite(dt)||dt<=0)return;
    const until=Math.min(seconds,g.time+dt);
    // Split exactly at each crossing, so low frame rates cannot skip collisions.
    function move(t){
      const reach=(t-g.time)*speed;g.x+=clamp(g.target-g.x,-reach,reach);g.time=t;
    }
    schedule(g,rand);
    for(const row of g.rows){
      if(!row.resolved&&row.at<=until){
        move(row.at);resolve(g,row);schedule(g,rand);
      }
    }
    move(until);schedule(g,rand);
    g.effects=g.effects.filter(e=>g.time-e.at<.85);
    g.rows=g.rows.filter(r=>g.time-r.at<.42);
    if(until>=seconds)g.mode='done';
  }
  return {fresh,start,pause,steer,tick,seconds,lanes,duration};
})();
if(typeof module!=='undefined')module.exports=Voyage;
