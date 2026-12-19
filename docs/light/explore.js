'use strict';
(()=>{
 const $=id=>document.getElementById(id), draw=$('draw');
 const cards=[...document.querySelectorAll('[data-kind]')];
 const buttons=[...document.querySelectorAll('.filter button')];
 const key='civic.light.played.v1';
 let saved=[];
 function temporary(){ $('note').textContent=' 浏览器无法保存，勾选只在当前页有效。' }
 try{
  const data=JSON.parse(localStorage.getItem(key));
  if(Array.isArray(data))saved=data;
 }catch{temporary()}
 function played(card){return card.querySelector('input').checked}
 function pending(){return cards.filter(c=>!c.hidden&&!played(c))}
 function update(){
  const n=pending().length;
  $('counts').textContent='已玩 '+cards.filter(played).length+' / '+cards.length+'　当前还有 '+n+' 个没玩过';
  draw.textContent=n?'抽一个没玩过的':'随机再玩一个';
 }
 cards.forEach(card=>{
  const check=card.querySelector('input');
  card.querySelector('label').hidden=false;
  check.checked=saved.includes(card.id);
  check.onchange=()=>{
   try{localStorage.setItem(key,JSON.stringify(cards.filter(played).map(c=>c.id)))}catch{temporary()}
   update();
  };
 });
 buttons.forEach((button,i)=>button.onclick=()=>{
  buttons.forEach(b=>b.setAttribute('aria-pressed',b===button));
  cards.forEach(c=>{c.hidden=i!==0&&c.dataset.kind!==button.textContent;c.classList.remove('chosen')});
  update();
 });
 draw.onclick=()=>{
  const choices=pending().length?pending():cards.filter(c=>!c.hidden);
  const card=choices[Math.floor(Math.random()*choices.length)];
  cards.forEach(c=>c.classList.toggle('chosen',c===card));
  card.querySelector('a').focus({preventScroll:true});card.scrollIntoView({block:'center'});
 };
 draw.hidden=false;document.querySelector('.filter').hidden=false;update();
})();
