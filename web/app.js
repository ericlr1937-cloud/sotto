import {icon} from './icons.js';
import {setupTeam} from './team.js';
import {setupDictation} from './dictation.js';
import {setupPairing} from './pairing.js';
import {setupAudioSettings} from './audio-settings.js';
import {getVoiceAudioStatus,refreshVoiceAudio,setVoiceMaskStatus,subscribeVoiceAudioStatus} from './voice-audio.js';
import {loadVoiceModelStatus,mountVoiceModelSettings,resolvedVoiceModel,subscribeVoiceModel} from './voice-settings.js';
import {brand, locale, t} from './workspace/locale.js';

const $ = selector => document.querySelector(selector);
const pages = {device:[t('设备','Device'),'device'],team:[t('团队','Team'),'users'],me:[t('我的','Me'),'user']};
const state = {link:'off',muted:true,mode:'dictation',powerOff:false,room:null,status:null,route:'device'};
const device = () => ({connected:state.link === 'connected',muted:state.muted,simulated:true});
const statusLabel = () => ({
  off:state.powerOff?t('已关机','Powered off'):t('未连接','Not connected'),
  reading:t('读取中','Connecting'),pair:t('配对中','Pairing'),connected:t('已连接','Connected'),
}[state.link]);
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
$('.device-nav').setAttribute('aria-label',t('语音设备导航','Voice device navigation'));
const helpLabel=t('使用说明','Help');
$('.header-help').setAttribute('aria-label',helpLabel);
$('.header-help').title=helpLabel;
$('#sheet-close').setAttribute('aria-label',t('关闭','Close'));
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon,19));
function load(key,fallback) {
  try {return JSON.parse(localStorage.getItem('nearvoice.'+key)) ?? fallback;} catch {return fallback;}
}
let history = load('history',[]);
if (!Array.isArray(history)) history=[];
let editor = load('editor','');
let noticeTimer,connectTimer,afterClose;
function store(key,value) {
  try {localStorage.setItem('nearvoice.'+key,JSON.stringify(value));return true;}
  catch {notify(t('浏览器没有可用存储空间，本次更改仅在当前页面保留。','Browser storage is unavailable. This change will last until you leave this page.'));return false;}
}
function notify(message) {
  clearTimeout(noticeTimer);
  $('#notice').textContent=message;$('#notice').hidden=false;
  noticeTimer=setTimeout(()=>{$('#notice').hidden=true;},3800);
}
const sheet=$('#sheet');
function closeSheet() {if(sheet.open)sheet.close();cleanSheet();}
function cleanSheet(){const fn=afterClose;afterClose=null;fn?.();}
sheet.addEventListener('close',()=>{if(!sheet.open) cleanSheet();});
sheet.addEventListener('click',e=>{if(e.target===sheet)closeSheet();});
$('#sheet-close').onclick=closeSheet;
function openSheet(title,html,cleanup) {
  cleanSheet();
  $('#sheet-title').textContent=title;$('#sheet-content').innerHTML=html;afterClose=cleanup;
  positionOverlays();
  if(!sheet.open)sheet.showModal();
}
function action(id,text,glyph,primary=false) {
  return `<button type="button" data-act="${id}" class="button ${primary?'dark':''}">${glyph?icon(glyph,16):''}${text}</button>`;
}
function heading(title,glyph) {
  return `<div class="section-head"><h2>${title}</h2><span class="heading-icon">${icon(glyph,17)}</span></div>`;
}
function modeRow(id,title,description,glyph) {
  const active=state.mode===id;
  return `<button class="mode-row ${active?'selected':''}" data-mode="${id}" aria-pressed="${active}"><span class="mode-glyph">${icon(glyph,18)}</span><span><strong>${title}</strong><small>${description}</small></span><span class="mode-check">${active?icon('check',12):''}</span></button>`;
}
function soundLine(kind,title,glyph) {
  return `<button type="button" class="sound-line" data-act="audio-${kind}"><span class="sound-badge">${icon(glyph,18)}</span><span><strong>${title}</strong><small></small></span><span class="sound-side"><span></span>${icon('chevron-right',15)}</span></button>`;
}
function updateSoundLines(audio = getVoiceAudioStatus()) {
  const input = $('[data-act="audio-input"]');
  const output = $('[data-act="audio-output"]');
  if (!input || !output) return;
  input.querySelector('small').textContent = audio.inputLabel || t('系统默认麦克风','System microphone');
  input.querySelector('.sound-side span').textContent = !audio.inputAvailable ? t('暂不可用','Unavailable') : t('收音','Input');
  output.querySelector('small').textContent = audio.outputLabel || t('跟随系统播放','Follows system playback');
  output.querySelector('.sound-side span').textContent = !audio.outputAvailable ? t('暂不可用','Unavailable')
    : audio.outputIsHeadphones ? t('耳机输出','Headphone output') : audio.outputKind === 'selected' ? t('已选择','Selected') : t('系统输出','System output');
}
function renderHome() {
  const connected=device().connected;
  const isTeam=state.mode==='team';
  const micText=connected
    ? (state.muted?t('麦克风已静音','Microphone muted'):t('麦克风开启','Microphone on'))
    : state.link==='reading'?t('正在读取麦克风状态','Checking microphone status'):t('麦克风状态未知','Microphone status unknown');
  const status=statusLabel()+(connected?' · '+t('模拟','Demo'):'');
  const buttonLabel=connected
    ? (state.muted?t('开启麦克风','Unmute'):t('静音','Mute'))
    : state.link==='reading'?t('读取状态…','Connecting…'):t('连接面罩','Connect mask');
  const buttonState=connected?(state.muted?t('静音','Muted'):t('开麦','Mic on')):status;
  $('#device-view').innerHTML=`<div class="home-grid">
    <article class="card hero-card">
      <div class="hero-head"><h2>${t('私密语音面罩','Privacy voice mask')}</h2><span class="pill" aria-live="polite"><i class="dot ${connected?'on':state.link==='reading'?'wait':''}"></i>${status}</span></div>
      <button type="button" class="hero-art ws-mask-preview" data-act="mask-viewer" aria-label="${t('查看面罩 3D 结构','Explore the 3D mask')}">
        <img class="ws-mask-photo" src="assets/mask-cad-preview.webp" alt="" draggable="false">
        <span class="ws-mask-preview-badge" aria-hidden="true">${icon('cube',14)}3D</span>
      </button>
      <div class="hero-foot"><span class="mini-state">${icon(connected&&!state.muted?'mic':connected?'mic-off':'radio',16)}${micText}</span>
      ${connected?`<span class="pill hero-status-compact" aria-hidden="true">${status}</span>`:''}
      <button type="button" class="button dark" data-act="${connected?'toggle':'connect'}" aria-label="${buttonLabel} · ${connected?micText:status}">
        <span class="hero-action-full">${connected?'':icon('bluetooth',16)}${buttonLabel}</span>
        <span class="hero-action-compact" aria-hidden="true">${buttonState}${icon(connected?(state.muted?'mic-off':'mic'):'bluetooth',16)}</span>
      </button></div>
    </article>
    <article class="card sound-card"><div class="section-head"><h2>${t('声音设备','Audio devices')}</h2><button class="sound-info" aria-label="${t('声音设备说明','About audio devices')}" data-act="audio-info">${icon('info',16)}</button></div>
      ${soundLine('input',t('收音设备','Microphone input'),'mic')}
      ${soundLine('output',t('外接耳机','External headphones'),'headphones')}
    </article>
    <article class="card mode-card">${heading(t('工作模式','Voice modes'),'radio')}
      <div class="mode-list">${modeRow('dictation',t('AI 口述','AI dictation'),t('将说的话转成文字','Turn speech into text'),'wave')}${modeRow('team',t('团队语音','Team voice'),state.room?t('正在通话','In a call')+' · '+escape(state.room):t('与房间里的成员通话','Talk with people in a room'),'users')}</div>
      <button class="mode-action" data-act="mode-start">${isTeam?(state.room?t('返回通话','Return to call'):t('进入团队','Open Team')):t('开始口述','Start dictation')}<span>${icon('arrow-up-right',16)}</span></button>
    </article>
    <article class="card key-card">${heading(t('面罩实体键','Mask button'),'key')}<div class="key-actions"><p class="key-caption" id="press-tip">${t('短按切换静音','Press to mute or unmute')}<br>${t('长按 3 秒开关机','Hold for 3 seconds to turn on or off')}</p><button id="physical-key" class="physical-key" aria-label="${t('模拟实体键','Simulate the mask button')}" aria-describedby="press-tip">${icon('power',22)}</button></div><button data-act="key-help" class="key-help">${t('查看按键操作','Button controls')}</button></article>
    </div>`;
  bindKey($('#physical-key'));
  setVoiceMaskStatus({maskConnected:connected,maskMuted:state.muted,maskLink:state.link,maskPowerOff:state.powerOff,mode:state.mode});
  updateSoundLines();
}
function addHistory(entry) {
  history.unshift({...entry,id:globalThis.crypto?.randomUUID?.() || String(Date.now())+'-'+Math.random(),time:entry.time||new Date().toISOString()});
  const stored=store('history',history);
  renderMe();
  return stored;
}
function date(value){return new Date(value).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});}
function listRow(attrs,title,detail,glyph) {
  return `<button class="list-row" ${attrs}><span class="heading-icon">${icon(glyph,17)}</span><span><strong>${escape(title)}</strong><small>${escape(detail)}</small></span>${icon('chevron-right',16)}</button>`;
}
function historyTitle(entry) {
  if(entry.type!=='call')return entry.title;
  if(entry.room==='demo'||entry.title==='设计工作室'||entry.title==='Design Studio')return t('设计工作室','Design Studio');
  if(entry.room==='live'||entry.title==='双人语音'||entry.title==='Two-person voice')return t('双人语音','Two-person voice');
  return entry.title;
}
function historyDetail(entry) {
  if(entry.type!=='call')return t('口述草稿','Dictation draft');
  const legacy=String(entry.detail??'').match(/^(示例通话|双人通话|未接通|Demo call|Two-person call|Call not connected) · (\d{2,}:\d{2})$/);
  const duration=entry.duration||legacy?.[2];
  if(!duration)return entry.detail;
  const demo=entry.room==='demo'||['示例通话','Demo call'].includes(legacy?.[1]);
  const live=entry.connected===true||['双人通话','Two-person call'].includes(legacy?.[1]);
  return (demo?t('通话预览','Call preview'):live?t('双人通话','Two-person call'):t('未接通','Call not connected'))+' · '+duration;
}
function renderMe() {
  const meta = state.status;
  const asr=meta?.transcription ? resolvedVoiceModel(meta)?.name || meta.model : meta?t('当前入口未启用','Unavailable here'):t('正在读取…','Checking…');
  const currentEditor = meta?.availableEditors?.includes(editor) ? editor : '';
  $('#me-view').innerHTML=`<div class="me-grid"><article class="card history-card"><h2>${t('历史记录','History')}</h2>${history.length?history.map(h=>listRow('data-history="'+escape(h.id)+'"',historyTitle(h),historyDetail(h)+' · '+date(h.time),h.type==='call'?'phone':'document')).join(''):`<div class="empty-history"><span class="heading-icon">${icon('clock',23)}</span><h3>${t('还没有历史记录','No history yet')}</h3><p>${t('保存的口述草稿和已结束的通话会显示在这里。','Saved dictation drafts and completed calls appear here.')}</p>${action('dictate',t('开始一次口述','Start dictation'),'mic')}</div>`}</article>
    <article class="card models-card"><h2>${t('模型选择','Local models')}</h2>${listRow('data-act="asr"',t('语音识别','Speech recognition'),asr,'wave')}${listRow('data-act="editors"',t('文字整理','Draft cleanup'),currentEditor || t('保留原始转写','Keep original transcript'),'chip')}${listRow('data-act="pair-host"',meta?.canShowPairing?t('手机配对','Pair a phone'):meta?.paired?t('已配对此 Mac','Paired with this Mac'):t('配对此 Mac','Pair with a Mac'),meta?.canShowPairing?t('查看六位配对码','View the six-digit pairing code'):t('使用 Mac 上的语音模型','Use the voice models on a Mac'),'mobile')}</article></div>`;
}
function showHistory(id) {
  const entry=history.find(h=>h.id===id);if(!entry)return;
  openSheet(entry.type==='call'?historyTitle(entry):t('口述草稿','Dictation draft'),`<p class="meta">${date(entry.time)}${entry.model?' · '+escape(entry.model):''}</p><p class="record-text">${escape(entry.type==='call'?historyDetail(entry):entry.text)}</p>${entry.original&&entry.original!==entry.text?'<details><summary>'+t('原始转写','Original transcript')+'</summary><p class="record-text">'+escape(entry.original)+'</p></details>':''}`);
}
const team=setupTeam({root:$('#team-view'),getDevice:device,toggleMic,addHistory,notify,icon,connectDevice:()=>{go('device');showAction('connect');},onRoom:name=>{
  state.room=name;if(name)state.mode='team';renderHome();
}});
function updateDevice(){renderHome();team.syncDevice();}
function toggleMic() {
  if(!device().connected)return;
  state.muted=!state.muted;updateDevice();notify(state.muted?t('模拟面罩已静音','Simulated mask muted'):t('模拟面罩麦克风已开启','Simulated mask microphone on'));
}
function connect() {
  clearTimeout(connectTimer);state.link='reading';state.powerOff=false;state.muted=true;
  updateDevice();
  connectTimer=setTimeout(()=>{state.link='connected';updateDevice();notify(t('模拟面罩已连接，麦克风已静音','Simulated mask connected with the microphone muted'));},650);
}
function keyRelease(ms) {
  if(ms>=6000&&!device().connected&&state.link!=='reading'){
    state.link='pair';state.powerOff=false;updateDevice();notify(t('已进入模拟配对，可点击「连接面罩」','Simulated pairing started. Select Connect mask to continue.'));return;
  }
  if(ms>=3000){
    if(device().connected||state.link==='reading'){clearTimeout(connectTimer);state.link='off';state.powerOff=true;state.muted=true;updateDevice();notify(t('模拟面罩已关机','Simulated mask powered off'));}
    else connect();
    return;
  }
  if(device().connected) toggleMic();else notify(t('请先连接模拟面罩，或长按 3 秒开机','Connect the simulated mask or hold the button for 3 seconds to turn it on.'));
}
function bindKey(el) {
  let start=null;
  const press=()=>{if(start!==null)return;start=performance.now();el.classList.add('holding');};
  const release=()=>{if(start===null)return;const ms=performance.now()-start;start=null;el.classList.remove('holding');keyRelease(ms);};
  const cancel=()=>{start=null;el.classList.remove('holding');};
  el.onpointerdown=e=>{if(e.button!==0)return;el.setPointerCapture(e.pointerId);press();};
  el.onpointerup=e=>{const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancel();else release();};
  el.onpointercancel=cancel;el.oncontextmenu=e=>e.preventDefault();
  el.onkeydown=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();press();}if(e.key==='Escape')cancel();};
  el.onkeyup=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();release();}};
  el.onblur=cancel;
  el.onclick=e=>{if(e.detail===0 && !e.pointerType)keyRelease(0);};
}
function nav() {
  const requested=location.hash.slice(1);
  state.route=Object.hasOwn(pages,requested)?requested:'device';
  for(const id of Object.keys(pages)) {
    $('#'+id+'-view').hidden=state.route!==id;
  }
  for (const link of $('.device-nav').querySelectorAll('a')) {
    if (link.dataset.route===state.route) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  document.title=pages[state.route][0]+' · '+brand;
  window.parent.postMessage({type:'sotto-device-route',route:state.route},location.origin);
  requestAnimationFrame(reportSize);
}
function go(id) {
  if(!Object.hasOwn(pages,id))return;
  if(location.hash!=='#'+id)window.history.replaceState(null,'','#'+id);
  nav();
}
window.sottoVoiceRoute=go;
window.sottoVoiceLeave=()=>{
  if(!sheet.open)return;
  const stop=sheet.querySelector('#dictation [data-dict="stop"]');
  if(stop){stop.click();return;}
  if(!sheet.querySelector('#dictation [data-orb-state="thinking"]'))closeSheet();
};
window.sottoVoiceOpenConnect=()=>{go('device');showAction('connect');};
window.sottoVoiceOpenAudio=(kind='output')=>{
  go('device');
  openAudioSettings(kind==='input'?'input':'output');
};
window.addEventListener('message',event=>{
  if(event.origin===location.origin&&event.source===window.parent&&event.data?.type==='sotto-device-audio'){
    window.sottoVoiceOpenAudio(event.data.kind);
  }
});
$('.device-nav').innerHTML=Object.entries(pages).map(([id,[label,glyph]])=>
  `<a href="#${id}" data-route="${id}" aria-controls="${id}-view">${icon(glyph,16)}${label}</a>`
).join('');
$('.device-nav').addEventListener('click',event=>{
  const link=event.target.closest('[data-route]');
  if(!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)return;
  event.preventDefault();
  go(link.dataset.route);
});
const content=$('.device-content');
let lastHeight=0;
function reportSize() {
  const height=Math.ceil(content.getBoundingClientRect().height);
  if(height && height!==lastHeight) {
    lastHeight=height;
    window.parent.postMessage({type:'sotto-device-size',height},location.origin);
  }
  positionOverlays();
}
function positionOverlays() {
  const bounds=window.frameElement?.getBoundingClientRect();
  if(!bounds?.height)return;
  const parentViewport=window.parent.visualViewport;
  const viewportTop=parentViewport?.offsetTop||0;
  const viewportHeight=parentViewport?.height||window.parent.innerHeight;
  const top=Math.max(0,viewportTop-bounds.top);
  const bottom=Math.min(bounds.height,viewportTop+viewportHeight-bounds.top);
  if(bottom<=top)return;
  const root=document.documentElement;
  root.style.setProperty('--device-overlay-center',((top+bottom)/2)+'px');
  root.style.setProperty('--device-overlay-height',(bottom-top)+'px');
  root.style.setProperty('--device-overlay-bottom',(bounds.height-bottom+18)+'px');
}
new ResizeObserver(reportSize).observe(content);
window.addEventListener('resize',positionOverlays);
if(window.frameElement) {
  window.parent.addEventListener('scroll',positionOverlays,{capture:true,passive:true});
  window.parent.visualViewport?.addEventListener('resize',positionOverlays);
}
const openAudioSettings=setupAudioSettings({openSheet,icon});
const openWritingAssistant=window.parent!==window
  ?text=>window.parent.postMessage({type:'sotto-dictation-draft',text},location.origin):undefined;
const dictation=setupDictation({openSheet,closeSheet,icon,notify,addHistory,refreshStatus,getStatus:()=>state.status,getEditor:()=>editor,openWritingAssistant});
const pairHost=setupPairing({getStatus:()=>state.status,refresh:refreshStatus,openSheet,closeSheet,notify});
window.sottoVoiceBusy=()=>team.isBusy()||dictation.isBusy();
function openDictation(recordImmediately=false){
  if(sheet.open&&sheet.querySelector('#dictation'))return;
  if(state.room){openSheet(t('团队通话进行中','Team call in progress'),sheetCopy(t('离开当前通话后，即可开始口述。','Leave the call to start dictation.'))+action('back-room',t('返回通话','Return to call'),'phone',true));return;}
  dictation(recordImmediately);
}
window.sottoVoiceOpenDictation=()=>{
  go('device');
  openDictation();
};
window.sottoVoiceToggleDictation=()=>{
  go('device');
  if(sheet.open&&sheet.querySelector('#dictation'))dictation.toggleRecording();
  else openDictation(true);
};
const sheetCopy=text=>'<p class="sheet-copy">'+text+'</p>';
const sheetNote=text=>'<div class="sheet-note">'+text+'</div>';
function chooseEditor() {
  const available=state.status?.availableEditors || [];
  const selected=available.includes(editor)?editor:'';
  openSheet(t('文字整理','Draft cleanup'),sheetCopy(t('转写完成后，可按需整理草稿。','Choose a model for optional cleanup after transcription.'))+
    ['',...available].map(m=>`<button data-editor="${escape(m)}" class="choice ${m===selected?'active':''}" aria-pressed="${m===selected}"><span>${escape(m||t('保留原始转写','Keep original transcript'))}</span><span class="mode-check">${m===selected?icon('check',12):''}</span></button>`).join('')+
    (available.length?'':'<p class="meta">'+t('当前入口未提供文字整理模型。','No cleanup model is available here.')+'</p>'));
}
function showAction(id) {
  switch(id){
    case 'mask-viewer':window.parent.postMessage({type:'sotto-device-mask-viewer'},location.origin);break;
    case 'connect':
      if(state.link==='reading')return;
      openSheet(t('连接面罩','Connect mask'),sheetCopy(t('连接模拟面罩后，可以试用实体键，并查看麦克风状态。','Connect a simulated mask to try its button and check microphone status.'))+action('pair',t('连接模拟面罩','Connect simulated mask'),'bluetooth',true));break;
    case 'pair':closeSheet();connect();break;
    case 'toggle':toggleMic();break;
    case 'mode-start':state.mode==='team'?go('team'):openDictation();break;
    case 'back-room':closeSheet();go('team');break;
    case 'dictate':openDictation();break;
    case 'editors':chooseEditor();break;
    case 'pair-host':pairHost();break;
    case 'asr':{
      let unmount;
      openSheet(t('语音识别','Speech recognition'),'<div id="voice-model-choice"></div>',()=>unmount?.());
      unmount=mountVoiceModelSettings($('#voice-model-choice'));
      break;
    }
    case 'audio-input':openAudioSettings('input');break;
    case 'audio-output':openAudioSettings('output');break;
    case 'audio-info':openSheet(t('声音设备','Audio devices'),
      sheetCopy(t('收音设备用于口述和双人通话。外接耳机用于播放通话音频，两者可分别设置。','The microphone is used for dictation and calls. External headphones play call audio. You can set each separately.'))+
      sheetNote(t('在系统设置中可配对蓝牙音频设备。','Pair Bluetooth audio devices in your system settings.')));break;
    case 'key-help':openSheet(t('面罩实体键','Mask button'),
      sheetCopy(t('按住「面罩实体键」上的电源键，松手时执行操作。也可以用空格键按住和松开。','Hold the power button in Mask button, then release to perform the action. You can also hold and release Space.'))+
      sheetNote(t('开机时短按一次，切换麦克风静音。<br>长按 3 秒，开机或关机。<br>关机时长按 6 秒，进入配对。','Press briefly to mute or unmute.<br>Hold for 3 seconds to turn on or off.<br>When off, hold for 6 seconds to start pairing.')));break;
    case 'help':openSheet(t('Sotto 使用说明','Sotto Help'),
      sheetCopy(t('在「设备」连接模拟面罩，短按实体键试静音。在「团队」发起双人通话。','Connect the simulated mask in Device and press the simulated button to try mute. Start a two-person call in Team.'))+
      sheetNote(t('用「AI 口述」录音或导入音频，确认保存后，在「我的」查看草稿。历史记录保存在当前浏览器。','Record or import audio with AI dictation. Save drafts to revisit them in Me. History is stored in this browser.')));break;
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button,a');if(!el)return;
  if(el.dataset.act)showAction(el.dataset.act);
  if(el.dataset.mode){
    if(state.room&&el.dataset.mode==='dictation'){showAction('back-room');notify(t('离开团队通话后即可切换工作模式','Leave the Team call to switch voice modes'));return;}
    state.mode=el.dataset.mode;renderHome();
  }
  if(el.dataset.nav)go(el.dataset.nav);
  if(el.dataset.history)showHistory(el.dataset.history);
  if(el.hasAttribute('data-editor')){editor=el.dataset.editor;const saved=store('editor',editor);closeSheet();renderMe();if(saved)notify(t('文字整理偏好已保存','Draft cleanup preference saved'));}
});
window.addEventListener('hashchange',nav);
window.addEventListener('storage',event=>{
  if(event.key==='nearvoice.history'){
    const items=load('history',[]);
    if(Array.isArray(items))history=items;
  } else if(event.key==='nearvoice.editor')editor=load('editor','');
  else return;
  renderMe();
});
renderHome();renderMe();nav();
subscribeVoiceAudioStatus(updateSoundLines);
subscribeVoiceModel(renderMe);
async function refreshStatus(){
  try{state.status=await loadVoiceModelStatus();}
  catch{state.status={transcription:false,availableEditors:[]};}
  renderMe();
}
window.addEventListener('focus',refreshStatus);
refreshStatus();
refreshVoiceAudio();
