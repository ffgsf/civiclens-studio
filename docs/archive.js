/* Keep the DOM shell separate from the React-owned archive panel. */
function vault() {
  const r=current;
  dialog('存档与读档','<div id="vault"></div>');
  modal.addEventListener('close',()=>window.CivicVault.close(),{once:true});
  window.CivicVault.mount($('#vault'),{run:r,topics:meta.topics,streets:meta.streets,labels:names,notify,
    async restore(a,mode){
      if(a.role!==role) throw Error("请先切换到对应演示身份。");
      const key='cl-replay-'+role+'-'+a.taskId;
      const prior=localStorage.getItem(key)||a.taskId;
      if(mode==='auto'){
        const existing=await api('task/'+prior+chosen()).catch(()=>null);
        if(existing && existing.question===a.question){
          await loadRun(prior);
          notify('已恢复原任务的最新状态 · '+names[existing.status]);
          return;
        }
      }
      modal.close();simulate=a.simulate;usingLLM=!!meta.model&&a.llm;
      cloudEnabled=false;if($('#cloud'))$('#cloud').checked=false;
      $('#sim').checked=simulate;$('#use').checked=usingLLM;
      setInput(a.question);const old=current?.id;
      await runTask(false,a.parent);
      if(current && current.id!==old){
        if(mode==='auto')localStorage.setItem(key,current.id);
        notify('已按存档重新计算，没有自动创建核查单。');
      }
    }
  })
}
