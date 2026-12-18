'use strict';
const HarborMemory=(()=>{
  const rounds=12;
  function fresh(best=0){
    const valid=Number.isInteger(best)&&best>=0&&best<=rounds;
    return {seq:[],phase:'idle',cursor:0,best:valid?best:0};
  }
  function draw(s,rng){
    const key=Math.floor(rng()*4);
    if(!Number.isInteger(key)||key<0||key>3)throw Error('无效的信号');
    s.seq.push(key);
  }
  function begin(s,rng=Math.random){
    if(!['idle','pass','lost','win'].includes(s.phase))return false;
    if(s.phase!=='pass'){s.seq=[];draw(s,rng)}
    draw(s,rng);s.cursor=0;s.phase='show';return true;
  }
  function replay(s){
    if(!['input','paused'].includes(s.phase))return false;
    s.phase='show';s.cursor=0;return true;
  }
  function pause(s){
    if(s.phase!=='show')return false;
    s.phase='paused';return true;
  }
  function listen(s){
    if(s.phase!=='show')return false;
    s.phase='input';return true;
  }
  function pick(s,key){
    if(s.phase!=='input'||!Number.isInteger(key)||key<0||key>3)return false;
    if(s.seq[s.cursor]!==key){s.phase='lost';return true}
    s.cursor++;
    if(s.cursor===s.seq.length){
      const completed=s.seq.length-1;
      s.best=Math.max(completed,s.best);
      s.phase=completed===rounds?'win':'pass';
    }
    return true;
  }
  return {rounds,fresh,begin,replay,pause,listen,pick};
})();
if(typeof module!=='undefined')module.exports=HarborMemory;
