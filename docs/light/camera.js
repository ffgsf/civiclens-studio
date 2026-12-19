'use strict';
// 光圈、快门分母、ISO 都按近似整档排列。用真实值计算，接受标称值的微小舍入。
const Camera = (() => {
 const openings=[1.4,2,2.8,4,5.6,8,11,16], speeds=[15,30,60,125,250,500,1000,2000], gains=[100,200,400,800,1600,3200,6400];
 const scenes=[
  {name:'落日航班',near:'小飞机',far:'远处灯塔',distance:3,background:120,speed:3,points:[[35,47],[84.6,29]]},
  {name:'早班列车',near:'红列车',far:'远处楼群',distance:30,background:300,speed:22,points:[[69,48],[30,34]]}
 ];
 const baseAperture=5.6, baseShutterSeconds=1/250, baseIso=400;
 function calculate({scene,ap,sh,iso,far}){
  const {distance,background,speed}=scenes[scene];
  const aperture=openings[ap],denom=speeds[sh],shutterSeconds=1/denom, gain=gains[iso];
  const optics={focalLengthMm:70,focusDistanceM:far?background:distance,aperture};
  const ev=PhotoMath.calculateRelativeRenderedExposure({aperture,shutterSeconds,iso:gain,
   referenceAperture:baseAperture,referenceShutterSeconds:baseShutterSeconds,referenceIso:baseIso}).value;
  const recommended=PhotoMath.calculateEquivalentIso({aperture,shutterSeconds,baseAperture,baseShutterSeconds,baseIso}).value;
  const nearest=gains.reduce((best,v,i)=>Math.abs(Math.log2(v/recommended))<Math.abs(Math.log2(gains[best]/recommended))?i:best,0);
  const {nearLimitM,farLimitM}=PhotoMath.calculateDepthOfField({...optics,circleOfConfusionMm:.03}).value;
  const blur=PhotoMath.calculateDefocusCircle({...optics,subjectDistanceM:far?distance:background}).value.diameterMm*1200/36;
  const trail=PhotoMath.calculateProjectedMotionBlur({...optics,positionM:{x:0,y:0,z:distance},velocityMps:{x:speed,y:0,z:0},shutterSeconds}).value.distanceMm*1200/36;
  return {aperture,denom,gain,nearest,nearLimitM,farLimitM,blur,trail,...ev};
 }
 function tip(task,far,calc){
  const {stops,denom,aperture}=calc;
  if(far!==(task===2))return task===2?'把焦点换到远处。':'先对焦在运动的主体上。';
  if(task===0 && denom<1000)return '再快一点，试试 1/1000 秒。分母越大，曝光时间越短。';
  if(task===1 && denom>30)return '再慢一点，试试 1/30 秒。';
  if(task===2 && aperture>2.8)return '把光圈开到 f/2.8 或更大，注意数字要变小。';
  if(Math.abs(stops)>.35){
   const dark=stops<0;
   if(dark && calc.gain===6400)return 'ISO 已到上限。开大光圈或延长曝光时间。';
   if(!dark && calc.gain===100)return 'ISO 已到下限。缩小光圈或缩短曝光时间。';
   return (dark?'偏暗，试着提高':'偏亮，试着降低')+' ISO，也可以点「帮我调 ISO」。';
  }
  return '';
 }
 return {scenes,calculate,tip};
})();
