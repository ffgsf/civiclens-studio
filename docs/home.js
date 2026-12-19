(()=>{
 const byId=id=>document.getElementById(id)
 const input=byId('query')
 const entries=[...document.querySelectorAll('[data-tags]')]
 const key='civic.home.recent.v1'
 const recent=byId('recent')
 const known=new Map(entries.map(a=>[a.getAttribute('href'),a]))
 let history=[]
 function read(){
   try{
     const saved=JSON.parse(localStorage.getItem(key)||'[]')
     history=Array.isArray(saved)?[...new Set(saved.filter(path=>known.has(path)))].slice(0,3):[]
   }catch{history=[]}
 }
 function render(){
   recent.querySelectorAll('a').forEach(a=>a.remove())
   for(const path of history){
     const a=known.get(path).cloneNode(true)
     a.hidden=false
     a.removeAttribute('data-tags')
     recent.insertBefore(a,byId('forget'))
   }
   recent.hidden=!history.length
 }
 function remember(e){
   if(e.defaultPrevented||e.button>1)return
   const a=e.target.closest('a')
   if(!a)return
   const path=a.getAttribute('href').split('#')[0]
   if(!known.has(path))return
   read()
   history=[path,...history.filter(x=>x!==path)].slice(0,3)
   try{localStorage.setItem(key,JSON.stringify(history))}catch{}
 }
 document.addEventListener('click',remember)
 document.addEventListener('auxclick',remember)
 byId('forget').onclick=()=>{
   try{localStorage.removeItem(key)}catch{}
   history=[]
   render()
   input.focus()
 }
 window.addEventListener('pageshow',()=>{read();render()})
 byId('finder').hidden=false
 function filter(){
   const words=input.value.toLowerCase().replace(/我想|帮我|给|做个|一下|的|配(?=字幕)|[，。？！]/g,' ').trim().split(/\s+/)
   for(const a of entries){
     const text=(a.textContent+a.dataset.tags).toLowerCase()
     a.hidden=!words.every(w=>text.includes(w))
   }
   for(const group of document.querySelectorAll('#directory > .shelf:not(#recent)')){
     group.hidden=!group.querySelector('a:not([hidden])')
   }
   const count=entries.filter(a=>!a.hidden).length
   byId('hint').textContent=!input.value?'只在本页查找，不保存搜索词。':count?
     '找到 '+count+' 个入口。按 ↓ 选择，回车打开。':'没找到。换个短词试试，或点「显示全部」。'
 }
 function reset(){input.value='';filter();input.focus()}
 byId('resetList').onclick=reset
 input.oninput=filter
 byId('directory').addEventListener('keydown',e=>{
   if(e.isComposing)return
   if(e.key==='Escape')return reset()
   const list=entries.filter(a=>!a.hidden)
   if(!list.length || (e.target!==input&&!list.includes(e.target)))return
   if(e.key==='Enter'&&e.target===input){e.preventDefault();list[0].click()}
   if(['ArrowDown','ArrowUp'].includes(e.key)){
     e.preventDefault()
     const i=list.indexOf(e.target)
     list[e.key==='ArrowDown'?(i+1)%list.length:i<=0?list.length-1:i-1].focus()
   }
 })
 window.addEventListener('pageshow',()=>{input.value='';filter()})
 filter()
})()
