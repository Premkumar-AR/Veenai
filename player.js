"use strict";
const $ = id => document.getElementById(id);
const audio = $("audio");
const firstFour = [1,2,3,4];
const allLines = Array.from({length:20}, (_,i) => i+1);
const swara = {S:"Sa", R:"Ri", G:"Ga", M:"Ma", P:"Pa", D:"Dha", N:"Ni", H:"Ṡa"};
const channelNames = {voice:"Mayur’s voice", veena:"Veena", beat:"Beat"};
const key = "veena-room-settings-v1";
const defaults = {order:firstFour, levels:{voice:85, veena:55, beat:42}, muted:{voice:false,veena:false,beat:false},announce:true,response:true,loop:true};
function readConfig() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  const cfg = JSON.parse(JSON.stringify(defaults));
  if (!saved || typeof saved !== "object") return cfg;
  if (Array.isArray(saved.order)) cfg.order = [...new Set(saved.order.filter(n => Number.isInteger(n) && n>=1 && n<=20))];
  for (const k of Object.keys(cfg.levels)) {
    const value = saved.levels?.[k];
    if (Number.isFinite(value)) cfg.levels[k] = Math.round(Math.max(0,Math.min(100,value)));
    if (typeof saved.muted?.[k] === "boolean") cfg.muted[k]=saved.muted[k];
  }
  for (const k of ["announce","response","loop"]) if (typeof saved[k]==="boolean") cfg[k]=saved[k];
  return cfg;
}
const cfg=readConfig();
function save() { try { localStorage.setItem(key,JSON.stringify(cfg)); } catch {} }
const paths={
  play:'<path d="M7 4.5 20 12 7 19.5Z" fill="currentColor" stroke="none"/>',
  pause:'<path d="M6 5h4v14H6zm8 0h4v14h-4z" fill="currentColor" stroke="none"/>',
  prev:'<path d="M5 5v14m13-13L8 12l10 6z" fill="currentColor"/>',
  next:'<path d="M19 5v14M6 6l10 6-10 6z" fill="currentColor"/>',
  repeat:'<path d="M3 11V9a4 4 0 0 1 4-4h11m-3-3 3 3-3 3M21 13v2a4 4 0 0 1-4 4H6m3 3-3-3 3-3"/>',
  mix:'<path d="M3 6h7m4 0h7M3 12h12m4 0h2M3 18h2m4 0h12"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
  voice:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M6 11a6 6 0 0 0 12 0m-6 6v4m-3 0h6"/>',
  veena:'<path d="M4 17 16 5m-1-2 5 5m-3-6 4 4M5 13c-1-.4-3 1.4-3 3.7a4.5 4.5 0 0 0 8.7 1C12 14.6 9 13 9 12"/>',
  beat:'<path d="m9 3-5 17h16L15 3zm3 13 5-8M5 17h14"/>'
};
function icon(name) {return '<svg width="20" height="20" viewBox="0 0 24 24" focusable="false" aria-hidden="true">'+paths[name]+'</svg>';}
for(const el of document.querySelectorAll("[data-icon]")) el.innerHTML=icon(el.dataset.icon);
let session=null, objectUrl="", wanted=false, version=0, shownLine=0, frame=0, pendingSeek=null;
if ("audioSession" in navigator) { try {navigator.audioSession.type="playback";} catch {} }
function message(s="") { $("message").textContent=s; }
function clock(t) { const n=Math.max(0, Math.floor(t+.0001)); return Math.floor(n/60)+":"+String(n%60).padStart(2,"0"); }
const pad=n=>String(n).padStart(2,"0");
function currentLine(t=audio.currentTime || 0) {
  if (!session?.lines.length) return null;
  return session.lines.find(row=>t<row.end-.00001) ?? session.lines[session.lines.length-1];
}
function anchor() {
  const time=pendingSeek??(audio.currentTime||0), row=currentLine(time);
  if (!row) return null;
  const part=time<row.demo?"start":time<row.turn?"demo":"turn";
  return {line:row.line,part,offset:time-row[part]};
}
function positionFrom(old) {
  if (!old || !session) return 0;
  const row=session.lines.find(r=>r.line===old.line);
  if (!row) return 0;
  const end=old.part==="start"?row.demo:old.part==="demo"?row.turn:row.end;
  if(end<=row[old.part]+.001) return old.part==="turn"?row.demo:row.start;
  return Math.min(end-.001,row[old.part]+Math.max(0,old.offset));
}
function setTime(t) {
  if(!session)return;
  const safe=Math.max(0, Math.min(session.duration,t));
  if (audio.readyState>=1) { try {audio.currentTime=safe;pendingSeek=null;} catch {pendingSeek=safe;} }
  else pendingSeek=safe;
}
function setMediaPosition() {
  if (!session || !navigator.mediaSession?.setPositionState) return;
  try {navigator.mediaSession.setPositionState({duration:session.duration, playbackRate:audio.playbackRate,position:Math.min(session.duration,Math.max(0,pendingSeek??audio.currentTime))});} catch {}
}
function showNotes(row) {
  if (row===shownLine) return;
  shownLine=row;
  const holder=$("notes"); holder.replaceChildren();
  if (!row) return;
  const letters=AudioLibrary.score[row-1];
  [...letters].forEach((letter,i)=>{
    if(i===4 || i===6){const bar=document.createElement("span");bar.className="bar";bar.setAttribute("aria-hidden","true");holder.append(bar);}
    const n=document.createElement("span");n.className="note";n.textContent=swara[letter];n.dataset.beat=i;
    if(letter==="H")n.setAttribute("aria-label","upper Sa");
    holder.append(n);
  });
  if(navigator.mediaSession && "MediaMetadata" in window){
    try{navigator.mediaSession.metadata=new MediaMetadata({title:"Line "+row+" · Dhattu Varisaigal",artist:"Mayur & veena",album:"Veena Practice Room"});}catch{}
  }
}
function display() {
  const ready=!!session, t=pendingSeek??(audio.currentTime||0), row=currentLine(t);
  $("play").disabled=!ready; $("prev").disabled=!ready; $("next").disabled=!ready;
  $("seek").disabled=!ready; const playing=ready && !audio.paused && !audio.ended;
  $("status").textContent=!ready?"Select a line":audio.ended?"Finished":playing?"Playing":t>.02?"Paused":"Ready";
  $("lamp").classList.toggle("lit",playing); const playingIcon=playing?"pause":"play";
  if($("play").dataset.mode!==playingIcon){$("play").dataset.mode=playingIcon;$("play").firstElementChild.innerHTML=icon(playingIcon);}
  $("play").setAttribute("aria-label",playing?"Pause practice set":"Play practice set");
  $("now").textContent=row?"Line "+pad(row.line):"Your practice set";
  $("position").textContent=row?(session.lines.indexOf(row)+1)+" of "+session.lines.length+" lines":"0 lines";
  const part=!row?"":t<row.demo?"Announcement":t<row.turn?"Listen":"Your turn";
  $("phase").textContent=!row?"Choose your lines below":(!playing && t<.01)?"Mayur & veena":part;
  showNotes(row?.line??0);
  const beat=row && part!=="Announcement" && !audio.ended?Math.floor((t-(part==="Listen"?row.demo:row.turn))/AudioLibrary.beatSeconds):-1;
  for(const tile of $("notes").querySelectorAll(".note")) tile.classList.toggle("active", +tile.dataset.beat===beat && (playing||t>.01));
  const ratio=ready?Math.min(1,t/session.duration):0;
  if(document.activeElement!==$("seek")||!$("seek").matches(":active")) $("seek").value=ratio*1000;
  $("seek").style.setProperty("--pct",(ratio*100)+"%");
  $("seek").setAttribute("aria-valuetext",clock(t)+" of "+clock(session?.duration??0));
  $("elapsed").textContent=clock(t);$("duration").textContent=clock(session?.duration??0);
}
function animate(){frame=0;display();if(!audio.paused && !audio.ended && !document.hidden)frame=requestAnimationFrame(animate);}
function redraw(){display();if(!frame && !audio.paused && !document.hidden)frame=requestAnimationFrame(animate);}
async function start() {
  if(!session) return;
  wanted=true;
  const token=version;
  if(audio.ended)setTime(0);
  try{await audio.play(); if(token===version)message();}
  catch(err){if(token!==version || err.name==="AbortError")return;wanted=false;message("Tap Play to resume audio in this browser.");display();}
}
function pause() {wanted=false;audio.pause();redraw();}
function rebuild(keep=true) {
  const old=keep?anchor():null, resume=wanted && !audio.ended;
  version++;const oldUrl=objectUrl;
  audio.pause();pendingSeek=null;wanted=resume;audio.loop=cfg.loop;
  if(!cfg.order.length){
    session=null;objectUrl="";wanted=false;audio.removeAttribute("src");audio.load();
    $("download").removeAttribute("href");$("download").setAttribute("aria-disabled","true");
    if(navigator.mediaSession){try {navigator.mediaSession.metadata=null;navigator.mediaSession.setPositionState?.();}catch{}}
  }else{
    session=AudioLibrary.render(cfg);
    objectUrl=URL.createObjectURL(session.blob);
    audio.src=objectUrl; audio.load();setTime(positionFrom(old));
    const link=$("download");link.href=objectUrl;link.download="Veena - lines "+cfg.order.map(pad).join("-")+".wav";link.setAttribute("aria-disabled","false");
    if(resume)start();
  }
  if(oldUrl)URL.revokeObjectURL(oldUrl);
  message();redraw();
}
function jump(direction){
  if(!session)return;
  const t=pendingSeek??audio.currentTime, row=currentLine(t), i=session.lines.indexOf(row);
  let index=direction<0 && t-row.start>2 ? i : i+direction;
  if(index<0)index=cfg.loop?session.lines.length-1:0;
  if(index>=session.lines.length)index=cfg.loop?0:session.lines.length-1;
  setTime(session.lines[index].start);redraw();setMediaPosition();
}
function loopUI(){$("repeat").setAttribute("aria-pressed",String(cfg.loop));audio.loop=cfg.loop;}
function createMixer(){
  for(const [id,name] of Object.entries(channelNames)){
    const div=document.createElement("div");div.className="channel";
    div.innerHTML='<button type="button" id="mute-'+id+'"><span class="glyph">'+icon(id)+'</span><span>'+name+'</span></button><input type="range" id="vol-'+id+'" min="0" max="100" aria-label="'+name+' volume"><output id="level-'+id+'" for="vol-'+id+'"></output>';
    $("mixer").append(div);
    const slider=$("vol-"+id), toggle=$("mute-"+id);
    function paint(val){
      const muted=cfg.muted[id];
      slider.value=val;slider.style.setProperty("--pct",val+"%");
      $("level-"+id).textContent=muted?"Off":val+"%";
      toggle.setAttribute("aria-pressed",String(muted));
      toggle.setAttribute("aria-label",(muted?"Unmute ":"Mute ")+name);
      toggle.title=(muted?"Unmute ":"Mute ")+name;
    }
    paint(cfg.levels[id]);
    toggle.addEventListener("click",()=>{cfg.muted[id]=!cfg.muted[id];paint(cfg.levels[id]);save();rebuild();});
    slider.addEventListener("input",()=>{cfg.muted[id]=false;paint(+slider.value);});
    slider.addEventListener("change",()=>{cfg.levels[id]=+slider.value;cfg.muted[id]=false;paint(cfg.levels[id]);save();rebuild();});
  }
}
function buildLibrary(){
  for(const n of allLines){
    const b=document.createElement("button");b.className="tile";b.dataset.line=n;
    const sample=[...AudioLibrary.score[n-1].slice(0,4)].map(c=>swara[c]).join(" ");
    b.innerHTML='<span class="tile-top"><span>Line '+pad(n)+'</span><span class="choice" aria-hidden="true">✓</span></span><span class="sample">'+sample+'</span>';
    b.setAttribute("aria-label","Line "+n+", "+sample);
    b.addEventListener("click",()=>select(cfg.order.includes(n)?cfg.order.filter(i=>i!==n):[...cfg.order,n]));
    $("grid").append(b);
  }
}
function selectionUI(){
  for(const b of $("grid").children)b.setAttribute("aria-pressed",String(cfg.order.includes(+b.dataset.line)));
  $("selection").textContent=cfg.order.length+" selected";$("order").replaceChildren();
  cfg.order.forEach((n,i)=>{
    const item=document.createElement("li"),label=document.createElement("span");
    label.textContent=(i+1)+".  Line "+pad(n);item.append(label);
    for(const step of [-1,1]){
      const dest=i+step, b=document.createElement("button");b.className="order-btn";
      b.textContent=step<0?"↑":"↓";b.disabled=dest<0||dest>=cfg.order.length;
      b.dataset.shift=step;b.dataset.line=n;b.setAttribute("aria-label","Move line "+n+(step<0?" earlier":" later"));
      b.onclick=()=>{const order=cfg.order.slice();[order[i],order[dest]]=[order[dest],order[i]];select(order);const keep=$("order").querySelector('[data-line="'+n+'"][data-shift="'+step+'"]');if(keep && !keep.disabled)keep.focus();};
      item.append(b);
    }
    $("order").append(item);
  });
}
function select(order){cfg.order=order.slice();save();selectionUI();rebuild();}
$("first4").onclick=()=>select(firstFour);$("all20").onclick=()=>select(allLines);$("clear").onclick=()=>select([]);
$("repeat").onclick=()=>{cfg.loop=!cfg.loop;save();loopUI();};
$("play").onclick=()=>audio.paused?start():pause();$("prev").onclick=()=>jump(-1);$("next").onclick=()=>jump(1);
$("seek").oninput=e=>{if(session){setTime(session.duration*(+e.target.value/1000));display();}};
for(const k of ["announce","response"]){$(k).checked=cfg[k];$(k).onchange=()=>{cfg[k]=$(k).checked;save();rebuild();};}
audio.addEventListener("loadedmetadata",()=>{if(pendingSeek!==null)setTime(pendingSeek);setMediaPosition();redraw();});
audio.addEventListener("timeupdate",()=>{redraw();setMediaPosition();});
audio.addEventListener("play",()=>{wanted=true;if(navigator.mediaSession)navigator.mediaSession.playbackState="playing";redraw();});
audio.addEventListener("pause",()=>{if(audio.paused){if(navigator.mediaSession)navigator.mediaSession.playbackState="paused";}redraw();});
audio.addEventListener("ended",()=>{wanted=false;redraw();});
audio.addEventListener("error",()=>{if(session && audio.error){wanted=false;message("Audio could not start. Try Save mix to open this set in your music player.");redraw();}});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)redraw();});
if(navigator.mediaSession){
  const actions={play:start,pause,previoustrack:()=>jump(-1),nexttrack:()=>jump(1),
    seekbackward:d=>{setTime(audio.currentTime-(d.seekOffset||10));redraw();},
    seekforward:d=>{setTime(audio.currentTime+(d.seekOffset||10));redraw();},
    seekto:d=>{if(Number.isFinite(d.seekTime)){setTime(d.seekTime);redraw();}},
    stop:()=>{pause();setTime(0);redraw();}};
  for(const [action,handler] of Object.entries(actions)){try{navigator.mediaSession.setActionHandler(action,handler);}catch{}}
}
function setupLessonPhoto() {
  const sheetLink = $("view-sheet");
  const sheetDialog = $("sheet-dialog");
  const sheetViewport = $("sheet-viewport");
  const sheetZoom = $("sheet-zoom");
  if (!sheetLink || !sheetDialog) return;
  sheetLink.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        typeof sheetDialog.showModal !== "function") return;
    event.preventDefault();
    if (!$("sheet-photo").hasAttribute("src")) $("sheet-photo").src = sheetLink.href;
    sheetDialog.showModal();
  });
  sheetZoom.addEventListener("click", () => {
    const enlarged = sheetViewport.classList.toggle("enlarged");
    sheetZoom.textContent = enlarged ? "Fit page" : "Zoom in";
    if (!enlarged) sheetViewport.scrollTo(0, 0);
  });
  sheetDialog.addEventListener("close", () => {
    sheetViewport.classList.remove("enlarged");
    sheetZoom.textContent = "Zoom in";
    sheetViewport.scrollTo(0, 0);
    sheetLink.focus({preventScroll:true});
  });
  sheetDialog.addEventListener("click", event => {
    if (event.target !== sheetDialog) return;
    const bounds = sheetDialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) sheetDialog.close();
  });
}
setupLessonPhoto();
createMixer();buildLibrary();selectionUI();loopUI();rebuild(false);
