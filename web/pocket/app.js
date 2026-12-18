/* Local-only note editor. Raw note content is never parsed as HTML. */
"use strict";
(() => {
  const p = PocketBook;
  const $ = id => document.getElementById(id);
  const key = "civiclens:pocket:v1";
  const weekdays = "日一二三四五六";
  const node = (name, text, cls) => {
    const el = document.createElement(name);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const pressed = (el, value) => el.setAttribute("aria-pressed", String(value));
  const button = (caption, fn, cls) => {
    const b = node("button", caption, cls);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  };
  const notify = (text, undo) => {
    $("notice").textContent = text;
    if (undo) $("notice").append(button("撤销", undo));
  };

  let book = p.fresh(), previous = null, corrupt = false, conflict = false;
  let incoming, planned, writingTimer, dayOnPage;
  let limit = 30, selected = new Set(), results = [], kind = "all", tag = "";
  function warning(text) {
    $("persist").classList.add("warn");
    $("persist").textContent = text;
  }
  try {
    previous = localStorage.getItem(key);
    if (previous !== null) book = p.read(previous);
  } catch {
    corrupt = previous !== null;
    warning("本页临时保存 · 请备份");
    notify(corrupt ? "原存档无法读取，未覆盖。可导入有效备份后主动选择替换。" :
      "浏览器未开放本地存储。请在离开前备份 JSON。");
  }
  function protect() {
    conflict = true;
    warning("存在其他更改 · 请备份");
    notify("另一窗口已改动存档。为避免覆盖，请备份本页 JSON，刷新后再合并。");
  }
  window.addEventListener("storage", event => {
    if ((event.key === key || event.key === null) && event.newValue !== previous) protect();
  });
  function persist(repair = false) {
    clearTimeout(writingTimer);
    writingTimer = null;
    if (conflict || (corrupt && !repair)) return;
    try {
      const data = p.serialize(book);
      if (localStorage.getItem(key) !== previous) return protect();
      localStorage.setItem(key, data);
      previous = data;
      corrupt = false;
      $("persist").classList.remove("warn");
      $("persist").textContent = "已存本浏览器";
    } catch {
      warning("未写入浏览器 · 请备份");
    }
  }
  // In-memory changes survive a storage quota error until the tab is closed.
  function apply(next, repair = false) {
    p.serialize(next);
    book = next;
    persist(repair);
  }

  const shiftDay = (today, offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12);
  const samples = [
    ["凌晨经过高架桥，想把列车的灯光剪成一条 20 秒的小片。先写六个镜头试试。", "影像 随记", ""],
    ["路灯报警阈值调高后，误报从 3 个点降到 1 个，却漏掉了 2 个轻微异常。复盘时把两列一起看。", "实验 复盘", ""],
    ["想试试把一周的随手记串成一篇短文。先挑一个值得追问的小问题。", "随记 阅读", "https://github.com/usememos/memos"]
  ].map(([text,tags,url],i) => ({...p.note({text,tags,url},null,shiftDay(new Date(),-i),()=>"example"+i),pinned:i===0}));
  let demo = !book.notes.length && !p.hasDraft(book.draft);
  const active = () => demo ? samples : book.notes;
  const filters = () => ({tag,kind,date:$("day").value,query:$("query").value});
  function reset(showDemo = false) {
    demo = showDemo;
    $("day").value = $("query").value = tag = "";
    kind = "all";
    render();
  }
  function drawDays() {
    const today = new Date();
    dayOnPage = p.day(today);
    $("month").textContent = (today.getMonth()+1)+" 月";
    $("date").textContent = today.getDate();
    $("weekday").textContent = "星期"+weekdays[today.getDay()];
    const counts = new Map();
    for (const n of active()) counts.set(n.day, (counts.get(n.day) || 0) + 1);
    $("days").replaceChildren();
    for (let i=-6; i<=0; i++) {
      const d = shiftDay(today, i), date = p.day(d), count = counts.get(date) || 0;
      const chosen = $("day").value === date;
      const b = button("", () => { $("day").value = chosen ? "" : date; render(); });
      b.title = date+" · "+count+" 条";
      b.setAttribute("aria-label", b.title);
      pressed(b, chosen);
      b.append(node("span", i ? weekdays[d.getDay()] : "今"), node("b", d.getDate()), node("i", "", count ? "filled" : ""));
      $("days").append(b);
    }
  }
  function byTag(t) {
    tag = tag === t ? "" : t;
    render();
  }
  function drawFilters() {
    const bar = $("filters");
    bar.replaceChildren();
    for (const [val, name] of [["all","全部"],["links","收藏链接"],["pinned","已置顶"]]) {
      const b = button(name, () => { kind = val; tag = ""; render(); });
      pressed(b, kind === val && !tag);
      bar.append(b);
    }
    const tags = new Map();
    for (const n of active()) for (const t of n.tags) tags.set(t, (tags.get(t) || 0)+1);
    for (const [t,count] of [...tags].sort((a,b)=>b[1]-a[1])) {
      const b = button("#"+t+" · "+count, () => byTag(t));
      pressed(b, tag === t);
      bar.append(b);
    }
  }
  function markSelected() {
    $("count").textContent = results.length+" 条 · 已选 "+selected.size;
    $("weekly").disabled = $("journal").disabled = !selected.size;
    $("choose").disabled = !results.length || selected.size === results.length;
    $("clear").hidden = !selected.size;
  }
  function card(n) {
    const chosen = selected.has(n.id);
    const item = node("article", undefined, "paper card"+(chosen?" selected":""));
    const head = node("div",undefined,"cardhead"), label = node("label"), box = node("input");
    box.type = "checkbox";
    box.checked = chosen;
    box.setAttribute("aria-label","选择 "+n.day+" "+(n.text.slice(0,38)||"收藏链接"));
    box.addEventListener("change", () => {
      if (box.checked) selected.add(n.id);
      else selected.delete(n.id);
      item.classList.toggle("selected",box.checked);
      markSelected();
    });
    label.append(box,node("span",n.day+"　"+new Date(n.created).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false})));
    head.append(label);
    if (!demo) {
      const star = button(n.pinned ? "★ 已置顶" : "☆ 置顶", () => togglePin(n), "star");
      pressed(star,n.pinned);head.append(star);
    } else head.append(node("span", n.pinned?"★ 置顶示例":"示例","star"));
    item.append(head);
    if (n.text) item.append(node("p", n.text, "body"));
    if (n.url) {
      const a = node("a", n.url+" ↗", "url");
      a.href = p.cleanURL(n.url);
      a.rel = "noopener noreferrer";
      a.target = "_blank";
      item.append(a);
    }
    const foot = node("div",undefined,"cardfoot"), tags = node("div",undefined,"tags");
    for (const t of n.tags) tags.append(button("#"+t, () => byTag(t), "tag"));
    foot.append(tags);
    if (!demo) {
      const controls = node("div",undefined,"cardtools");
      controls.append(button("编辑", () => edit(n)), button("删除", () => removeNote(n)));
      foot.append(controls);
    }
    if (n.tags.length || !demo) item.append(foot);
    return item;
  }
  function showList() {
    const list = $("list");
    list.replaceChildren();
    for (const n of results.slice(0,limit)) list.append(card(n));
    $("more").hidden = results.length <= limit;
    if (!results.length) {
      const empty = node("div",undefined,"empty");
      if (active().length) empty.append(node("p","暂时没有符合条件的记录。"),button("清空筛选",()=>reset(demo)));
      else empty.append(node("p","还没记过东西。写一小句，或只收藏一个网址。"),button("先看三条示例 →",()=>reset(true)));
      list.append(empty);
    }
    markSelected();
  }
  function render() {
    selected.clear();
    limit = 30;
    $("demo").hidden = !demo;
    pressed($("mine"),!demo);
    pressed($("examples"),demo);
    drawDays();
    drawFilters();
    results = p.match(active(),filters());
    showList();
  }
  function fillWriter() {
    const d = book.draft;
    for (const k of ["text","url","tags"]) $(k).value = d[k];
    $("error").textContent = "";
    $("writeTitle").textContent = d.edit ? "修改这笔" : "记一笔";
    $("cancel").hidden = !d.edit;
    $("shortcut").hidden = !!d.edit;
    $("add").textContent = d.edit ? "保存修改" : "收进簿子";
  }
  function captureDraft() {
    for (const k of ["text","url","tags"]) book.draft[k] = $(k).value;
  }
  function togglePin(n) {
    try {
      const changed = {...n, pinned:!n.pinned, updated:new Date().toISOString()};
      apply({...book,notes:book.notes.map(item=>item.id===n.id?changed:item)});
      render();
    } catch(e) { notify(e.message); }
  }
  function edit(n) {
    if (book.draft.edit === n.id) return $("text").focus();
    if (p.hasDraft(book.draft)) {
      $("error").textContent = "请先保存或清空正在编辑的草稿。";
      $("text").focus();
      return;
    }
    book.draft = {text:n.text,url:n.url,tags:n.tags.join(" "),edit:n.id};
    persist();
    fillWriter();
    $("text").focus();
  }
  function removeNote(n) {
    if (book.draft.edit===n.id) return notify("这条记录正在编辑，请先保存或取消编辑。");
    try { apply({...book,notes:book.notes.filter(item=>item.id!==n.id)}); }
    catch(e) { notify(e.message);return; }
    notify("已删除一条记录。", () => {
      try {
        if (!book.notes.some(item=>item.id===n.id)) apply({...book,notes:[n,...book.notes]});
        reset();
        notify("已恢复原记录。");
      } catch(e) { notify(e.message); }
    });
    render();
  }
  function saveNote(event) {
    event.preventDefault();
    captureDraft();
    try {
      const prior = book.notes.find(n=>n.id===book.draft.edit);
      const saved = p.note(book.draft,prior);
      const notes = prior ? book.notes.map(n=>n.id===prior.id?saved:n) : [saved,...book.notes];
      apply({...book,notes,draft:p.emptyDraft()});
      fillWriter();
      reset();
      if (!conflict && !corrupt) notify(prior?"已更新这笔。":"已收进我的记录。");
    } catch(e) { $("error").textContent = e.message; }
  }
  $("writer").noValidate = true;
  $("writer").addEventListener("submit",saveNote);
  $("writer").addEventListener("keydown",event=>{
    if (event.key==="Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) saveNote(event);
  });
  $("writer").addEventListener("input",()=>{
    captureDraft();
    $("error").textContent = "";
    clearTimeout(writingTimer);
    writingTimer = setTimeout(persist,300);
  });
  window.addEventListener("pagehide",()=>{ if (writingTimer) persist(); });
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden && writingTimer) persist();
    if (!document.hidden && dayOnPage!==p.day(new Date())) drawDays();
  });
  $("cancel").onclick = () => { book.draft = p.emptyDraft();persist();fillWriter(); };
  $("mine").onclick = () => reset();
  $("examples").onclick = () => reset(true);
  $("day").onchange = $("query").oninput = render;
  $("allDates").onclick = () => { $("day").value="";render(); };
  $("choose").onclick = () => { selected=new Set(results.map(n=>n.id));showList(); };
  $("clear").onclick = () => { selected.clear();showList(); };
  $("more").onclick = () => { limit+=30;showList(); };

  function download(content, ext, mime) {
    const url = URL.createObjectURL(new Blob([content],{type:mime+";charset=utf-8"}));
    const a = node("a");
    a.download = "灵感簿-"+p.day(new Date())+"."+ext;
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
  $("save").onclick = () => {
    try {
      download(p.serialize(book),"json","application/json");
      notify("已准备好 "+book.notes.length+" 条个人记录及当前草稿。请妥善保管明文备份。");
    } catch(e) { notify(e.message); }
  };
  $("md").onclick = () => {
    if (!book.notes.length) return notify("请先收进一条自己的记录。示例不计入导出。");
    download(p.markdown(book.notes),"md","text/markdown");
    notify("已导出全部已保存的个人记录，不含未保存的草稿。");
  };
  $("open").onclick = () => $("file").click();
  $("file").onchange = async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size>p.maxBytes) throw new Error("存档超过 4 MB。");
      incoming = p.read(await file.text());
      planned = p.planMerge(book,incoming);
      const {added,skip,copies} = planned;
      $("stats").textContent = "本机 "+book.notes.length+" 条，文件 "+incoming.notes.length+" 条。合并将新增 "+added+" 条，含 "+copies+" 个冲突副本，跳过 "+skip+" 条重复记录。";
      $("previewList").replaceChildren();
      for (const n of incoming.notes.slice(0,4)) $("previewList").append(node("li",n.day+"　"+(n.text||n.url).slice(0,54)));
      $("draftPolicy").textContent = "文件"+(p.hasDraft(incoming.draft)?"含":"不含")+"草稿。合并时"+(p.hasDraft(book.draft)?"保留本机草稿。":"沿用导入的草稿。");
      $("replace").textContent = "替换当前簿子";
      $("replace").dataset.confirm = "";
      $("loadError").textContent = "";
      $("preview").showModal();
    } catch(err) { notify("无法读档。"+err.message); }
  };
  function load(replace) {
    if (replace && !$("replace").dataset.confirm) {
      $("replace").dataset.confirm = "1";
      $("replace").textContent = "确认覆盖并替换";
      $("loadError").textContent = "将覆盖当前记录和草稿。若尚未备份，请先关闭此窗口并导出 JSON。";
      return;
    }
    try {
      apply(replace ? incoming : planned.book,replace);
      $("preview").close();
      reset();fillWriter();
      if (!conflict && !corrupt) notify("已载入 "+book.notes.length+" 条记录。");
    } catch(err) { $("loadError").textContent = err.message; }
  }
  $("replace").onclick = () => load(true);
  $("merge").onclick = () => load(false);
  document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  function writing(weekly) {
    const notes = results.filter(n=>selected.has(n.id));
    if (!notes.length) return;
    $("promptTitle").textContent = (weekly?"周报":"手记")+"提示词 · "+notes.length+" 条"+(demo?"示例":"");
    $("result").value = p.writing(notes,weekly,demo);
    $("copyInfo").textContent = "";
    $("prompt").showModal();
  }
  $("weekly").onclick = () => writing(true);
  $("journal").onclick = () => writing(false);
  $("copy").onclick = async () => {
    const input = $("result");
    try {
      await navigator.clipboard.writeText(input.value);
      $("copyInfo").textContent = "已复制，可粘贴到你选择的 AI 工具。";
    } catch {
      input.focus();input.select();
      $("copyInfo").textContent = "已选中，请按 Ctrl / ⌘ + C 或长按复制。";
    }
  };
  fillWriter();
  render();
})();
