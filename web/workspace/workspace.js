import {icon} from '../icons.js';
import {animateElement, moveIndicator} from '../pulse/motion.js';
import {editAnalysis, renderChart, presentChart as displayChart, chartDataCount as itemCount, chartTypes as typeNames, chartGlyph, canUseChart} from './analysis.js';
import {openContent, loadContent, presentContent, getUnreadSummary, unreadChangeEvent} from './content.js';
import {t, language, locale, brand, peopleNames as people, switchLanguage} from './locale.js';
import {getVoiceAudioStatus, subscribeVoiceAudioStatus} from '../voice-audio.js';
import {createHomeEditor} from './home-edit.js';
import {aiConfigPage, mountAIConfig, settingsPage, mountSettings} from './settings.js';
import {currentPalette, selectPalette, paletteKey} from './theme.js';
import {mountVoiceOrb, orbMaterialChange, readOrbMaterial, watchTypingOrb} from '../input-orb.js';
import {openOrbPicker} from './orb-picker.js';
import {workspaceActivity, historyKey, activityStyleKey} from './activity.js';
import {mountUsageMetrics, usageMetrics} from './usage-charts.js';
import {openWorkgroupDialog, unassignedLabel} from './workgroups.js';
import {createAssistant} from './assistant-page.js';
import {mountWorkspaceDrawer} from './drawer.js';
import {change as changeContent} from './content-data.js';
import {mountPanelResize} from './panel-resize.js';
import {mountFloatingOrb} from './floating-orb.js';
import {renderTokenUsage, tokenUsageChangeEvent, refreshTokenUsage} from './token-usage.js';
import {aiWorkspaceViews, aiWorkspaceNav, mountAIWorkspace} from './ai-workspace.js';
import {mountQuickCapture} from './quick-capture.js';

const mark = '<img class="ws-mark" src="workspace/brand.svg" alt="">';
const glassOrb = className => '<span class="'+className+' ws-glass-orb" aria-hidden="true"><span class="ws-orb-crest"></span></span>';
const signs = {
  settings:'<path d="m9.5 3-.6 2.1-1.8 1.1-2.2-.5L2.6 9.6l1.5 1.5v2l-1.5 1.5 2.3 3.9 2.2-.5 1.8 1.1.6 2h4.7l.6-2 1.8-1.1 2.2.5 2.3-3.9-1.6-1.5v-2l1.6-1.5-2.3-3.9-2.2.5-1.8-1.1-.6-2.1z"/><circle cx="12" cy="12" r="3.1"/>',
  bell:'<path d="M4 17h16l-2.1-3v-4a5.9 5.9 0 0 0-11.8 0v4zM9.6 20a2.8 2.8 0 0 0 4.8 0"/>',
  layout:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 4v16m0-7h11"/>',
  panelCollapse:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m7-11-3 3 3 3"/>',
  panelExpand:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m4-11 3 3-3 3"/>',
  overview:'<path d="m3.5 10 7.4-6a1.75 1.75 0 0 1 2.2 0l7.4 6v8.25A1.75 1.75 0 0 1 18.75 20H15v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5H5.25a1.75 1.75 0 0 1-1.75-1.75Z"/>',
  conversation:'<path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M8 10v2m4-5v7m4-5v3"/>',
  note:'<path d="M6 3h10l3 3v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M8 9h7m-7 4h6m-6 4h3"/>',
  analysis:'<path d="M3 20h18M5 16v-4m5 4V8m5 8v-6m5 6V4"/>',
  assistant:'<path d="M12 2.5c.8 5.7 3.5 8.4 9.5 9.5-6 1.1-8.7 3.8-9.5 9.5-1-5.9-3.7-8.4-9.5-9.5 5.8-1.1 8.5-3.8 9.5-9.5Z"/><path d="M12 10v4"/>',
  expand:'<path d="M13 4h7v7M20 4l-7 7M11 20H4v-7m0 7 7-7"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  orb:'<circle cx="12" cy="12" r="8.5"/><path d="M6.6 10.4a5.8 5.8 0 0 1 4-4"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.4"/><path d="m15.3 15.3 5 5"/>',
  sliders:'<path d="M3 7h8m5 0h5M3 17h3m5 0h10"/><circle cx="13.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  line:'<path d="m3 17 5-6 5 3 8-10"/>', bar:'<path d="M5 19V9m7 10V4m7 15v-6"/>',
  donut:'<circle cx="12" cy="12" r="8"/><path d="M12 4v5m5 3h3"/>',
  dots:'<path d="M5 18h.1m7 0h.1m7 0h.1M5 13h.1m7 0h.1m7 0h.1M12 8h.1m7 0h.1M19 3h.1" stroke-width="3.1"/>'
};
function glyph(name,size=18) {
  return signs[name] ? '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+signs[name]+'</svg>' : icon(name,size);
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const views = {overview:t('首页','Home'), conversation:t('对话','Chats'), note:t('工作笔记','Notes'), analysis:t('数据分析','Analytics'), assistant:'Sotto AI', 'ai-config':t('AI 配置','AI configuration')};
const deviceViews = ['device','team','me'];
const deviceLabel = t('语音设备','Voice devices');
const settingsLabel = t('通用设置','Settings');
const categories = {all:t('全部','All'), conversation:t('对话','Chats'), note:t('笔记','Notes'), analysis:t('分析','Charts')};
const chartKey = 'nearvoice-workspace-charts-v1';
const chatListKey = 'sotto-workspace-chat-list-v1';
const overviewDate = new Intl.DateTimeFormat(locale,{month:'long',day:'numeric',weekday:'long'});
function overviewGreeting(date) {
  const hour=date.getHours();
  if(hour<5 || hour>=18)return t('晚上好','Good evening');
  if(hour<11)return t('早上好','Good morning');
  if(hour<14)return t('中午好','Good afternoon');
  return t('下午好','Good afternoon');
}
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(9,30,0,0);
  return d.toISOString();
}
function sampleCharts() {
  return [
    {id:'sample-feedback', title:'访谈反馈分布', type:'dots', sample:true, updatedAt:daysAgo(1),
      rows:[['收音',12],['佩戴',18],['连接',8],['隐私',24],['续航',15]].map(([label,value])=>({label,value}))},
    {id:'sample-week', title:'口述练习时长（分钟）', type:'area', sample:true, updatedAt:daysAgo(3),
      rows:[['周一',12],['周二',17],['周三',13],['周四',22],['周五',26]].map(([label,value])=>({label,value}))}
  ];
}
function loadCharts() {
  const stored = localStorage.getItem(chartKey);
  if (stored === null) {
    const items = sampleCharts();
    localStorage.setItem(chartKey,JSON.stringify(items));
    return items;
  }
  const items = JSON.parse(stored);
  if (!Array.isArray(items) || !items.every(c=>c && typeof c.id==='string' && typeof c.title==='string' &&
    Object.hasOwn(typeNames,c.type) && Array.isArray(c.rows) && c.rows.every(r=>r && typeof r.label==='string' && Number.isFinite(r.value)))) throw Error('invalid data');
  return items;
}
function avatar(index) {
  return '<img class="ws-avatar" src="assets/avatar-'+(index+1)+'.webp" alt="">';
}
function action(name,body,cls='',label='') {
  return '<button type="button" data-work="'+esc(name)+'" class="'+cls+'"'+(label?' aria-label="'+esc(label)+'"':'')+'>'+body+'</button>';
}
function openMaskViewer(trigger) {
  const title = t('面罩结构','Mask assembly');
  const dialog = document.createElement('dialog');
  dialog.className = 'ws-mask-viewer';
  dialog.setAttribute('aria-labelledby','ws-mask-viewer-title');
  dialog.innerHTML = '<div class="ws-mask-viewer-head"><h2 id="ws-mask-viewer-title">'+title+'</h2>'+
    '<form method="dialog"><button class="ws-mask-viewer-close" aria-label="'+t('关闭','Close')+'" autofocus>'+
    glyph('x',20)+'</button></form></div><iframe title="'+title+'"></iframe>';
  const frame = dialog.querySelector('iframe');
  frame.src = 'mask-viewer.html?lang='+language+'&embed=1';
  const listeners = new AbortController();
  window.addEventListener('message',event=>{
    if(event.origin===location.origin && event.source===frame.contentWindow && event.data?.type==='sotto:mask-viewer-close') dialog.close();
  },{signal:listeners.signal});
  dialog.addEventListener('close',()=>{
    listeners.abort();
    dialog.remove();
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
  },{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
function relativeDate(time) {
  const d = new Date(time);
  if (!Number.isFinite(d.getTime())) return '';
  const now = new Date();
  return now.toDateString()===d.toDateString() ? d.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hour12:false}) :
    d.toLocaleDateString(locale,{month:'short',day:'numeric'});
}
function orbit(counts) {
  const colors = ['var(--s-night)','var(--s-cool)','var(--s-line)'];
  const total = counts.reduce((sum,c)=>sum+c,0);
  const dots = Array.from({length:88},(_,i)=>{
    const fraction = (i+.5)/88;
    const group = total ? (fraction<counts[0]/total ? 0 : fraction<(counts[0]+counts[1])/total ? 1 : 2) : -1;
    return '<path d="M80 5v'+(i%4===0?12:9)+'" transform="rotate('+i*360/88+' 80 80)" stroke="'+(colors[group]||'var(--home-orbit-empty,#ddd)')+'" stroke-width="2.05" stroke-linecap="round"/>';
  }).join('');
  return '<div class="ws-orbit"><svg viewBox="0 0 160 160" aria-hidden="true">'+dots+'<circle cx="80" cy="80" r="57" fill="none" stroke="var(--home-orbit-guide,#e8e8ea)" stroke-dasharray="1 4"/></svg></div>';
}

const metricNumber=new Intl.NumberFormat(locale);
function metric(value,unit) {
  return '<div class="ws-metric"><strong>'+metricNumber.format(value)+'</strong><span>'+unit+'</span></div>';
}

const displayedContent = () => presentContent(loadContent());
function groupAvatars(members) {
  return '<span class="ws-group-avatars" aria-hidden="true">'+members.slice(0,3).map(avatar).join('')+'</span>';
}
function shortMessage(c) {
  const last = c.messages.at(-1);
  return last ? (last.simulated?t('[模拟] ','[Demo] '):'')+(c.participants && last.author ? last.author+t('：',': ') : '')+last.text : t('暂无消息','No messages yet');
}
function route() {
  const hash = location.hash.slice(1);
  if(hash==='settings/models'){
    history.replaceState(history.state,'','#ai-config');
    return 'ai-config';
  }
  return Object.hasOwn(views,hash) || Object.hasOwn(aiWorkspaceViews,hash) || deviceViews.includes(hash) || hash==='settings' ? hash : 'overview';
}
export function mountWorkspace(root) {
  const params=new URLSearchParams(location.search);
  const standaloneQuick=params.get('quick')==='1';
  const nativeWorkspace=!standaloneQuick && navigator.userAgent.split(/\s+/).includes('SottoDesktop/1');
  if(!nativeWorkspace)watchTypingOrb();
  const nativeQuick=window.webkit?.messageHandlers?.sottoQuick;
  if(standaloneQuick&&(params.has('capture')||params.get('compose')==='1')){
    document.title='Sotto AI';
    root.className='ws-app';
    root.setAttribute('data-quick-standalone','');
    const openDestination=(view,id)=>{
      if(nativeQuick){
        nativeQuick.postMessage({command:'expand',capture:id||null,view});
        return;
      }
      const target=new URL('./',location.href);
      target.searchParams.set('lang',language);
      if(id)target.searchParams.set('capture',id);
      target.hash=view;
      window.open(target.href,'_blank','noopener');
    };
    const capture=mountQuickCapture(root,null,{
      standalone:true,
      closeHost:nativeQuick?()=>nativeQuick.postMessage('close'):undefined,
      notify:()=>{}, openArchive:id=>openDestination('assistant-captures',id),
      openAssistant:()=>openDestination('assistant')
    });
    window.sottoShowCapture=id=>id?void capture.openExisting(id):capture.openManual();
    window.sottoShowCapture(params.get('capture'));
    return;
  }
  let model = displayedContent(), charts = [], activity = [], chartError = false;
  let view = standaloneQuick?'assistant':route(), filter = 'all', query = '', expandedResults = 0;
  let workgroupFilter='all';
  let timer, deviceFrame, closeInline, selectedChat, closeSettings, pendingDeviceAction, pendingChat, assistant, pendingAssistant, returnToAssistant;
  let chartObserver, chatSplit, routeMotion;
  let chatListWidth=256, chatListCollapsed=false;
  let voice=getVoiceAudioStatus(), unread=getUnreadSummary();
  const wideChat=matchMedia('(min-width:701px)');
  try {
    const saved=JSON.parse(localStorage.getItem(chatListKey));
    if(Number.isFinite(saved?.width))chatListWidth=Math.min(420,Math.max(152,Math.round(saved.width)));
    chatListCollapsed=saved?.collapsed===true;
  } catch {}
  function refreshCharts() {
    try { charts=loadCharts(); chartError=false; }
    catch { chartError=true; }
  }
  refreshCharts();
  document.title = standaloneQuick?'Sotto AI':brand;
  root.className='ws-app';
  root.toggleAttribute('data-quick-standalone',standaloneQuick);
  root.dataset.orbMaterial = readOrbMaterial();
  window.addEventListener(orbMaterialChange, event => {
    root.dataset.orbMaterial = event.detail;
  });
  const nav = (key,label) => action('view:'+key,'<i class="ws-nav-glyph">'+glyph(key==='ai-config'?'chip':key)+(key==='conversation'?'<i class="ws-dot" data-unread="all" hidden></i>':'')+'</i><span>'+label+'</span>','ws-nav',label);
  const newChart = () => action('new-chart',glyph('plus',16)+'<span>'+t('新建分析','New chart')+'</span>','ws-black',t('新建分析','New chart'));
  const dockViews = ['overview','device','conversation','note','analysis'];
  const primaryViews = ['overview','conversation','assistant','note','analysis','device'];
  const orbLabel=t('唤起 Sotto AI','Open Sotto AI');
  const orbAttrs=' data-work="quick-ai" aria-controls="sotto-capture-popup" aria-haspopup="dialog" aria-label="'+orbLabel+
    '" aria-description="'+t('拖动或使用方向键移动','Drag or use the arrow keys to move')+'" title="'+orbLabel+'"';
  const dockLabels=t(['概览','设备','对话','笔记','分析'],['Home','Devices','Chats','Notes','Charts']);
  const dockItems=dockViews.map((k,i)=>nav(k,dockLabels[i])).join('');
  const quickMenu='<details class="ws-quick-actions"><summary class="ws-quick-control" aria-label="'+t('更多操作','More actions')+'" title="'+t('更多操作','More actions')+'">'+glyph('more',18)+'</summary><div class="ws-quick-menu">'+
    action('capture-page',glyph('note')+'<span>'+t('总结当前网页','Summarize this page')+'</span>')+
    action('view:assistant-captures',glyph('assistant')+'<span>'+t('快照','Snapshots')+'</span>')+
    action('assistant:workspace',glyph('analysis')+'<span>'+t('分析工作台数据','Analyze workspace data')+'</span>')+
    action('view:conversation',glyph('conversation')+'<span>'+views.conversation+'</span>')+
    action('orb-style',glyph('orb')+'<span>'+t('球体外观','Orb appearance')+'</span>')+'</div></details>';
  const fullLabel=t('打开完整助手','Open full assistant');
  const closeLabel=t('关闭快捷问答','Close quick chat');
  const fullUrl=new URL(location.href);
  fullUrl.searchParams.delete('quick');
  fullUrl.hash='assistant';
  const modelSettingsUrl=new URL(fullUrl);
  modelSettingsUrl.hash='ai-config';
  const quickHeader='<header class="ws-quick-head"><div class="ws-quick-title">'+mark+'<h2 id="ws-quick-title">Sotto AI</h2></div>'+
    action('quick-new',glyph('plus',18),'ws-quick-control',t('新对话','New chat'))+
    (standaloneQuick?'<a class="ws-quick-control" href="'+esc(fullUrl.href)+'" target="_blank" rel="noopener" title="'+fullLabel+'" aria-label="'+fullLabel+'">'+glyph('expand',17)+'</a>'
      :quickMenu+action('quick-expand',glyph('expand',17),'ws-quick-control',fullLabel))+
    (!standaloneQuick||nativeQuick?action('quick-close',glyph('x',18),'ws-quick-control',closeLabel):'')+'</header>';
  root.innerHTML = '<header class="ws-top"><a class="ws-brand" href="#overview" aria-label="'+t('Sotto 首页','Sotto home')+'">'+mark+'<strong>'+brand+'</strong></a><div class="ws-top-actions">'+
    action('language',t('EN','中文'),'ws-language',t('Switch to English','切换到中文'))+
    '<div class="ws-notifications">'+action('notifications',glyph('bell',19)+'<i class="ws-dot" data-unread="all" hidden></i>','ws-top-icon',t('通知','Notifications'))+'<section class="ws-notice-panel" aria-label="'+t('通知','Notifications')+'" hidden></section></div>'+
    '</div></header>'+
    '<div class="ws-layout"><nav class="ws-side ws-rail" aria-label="'+t('主导航','Main navigation')+'"><div class="ws-rail-links">'+primaryViews.map(k=>nav(k,k==='device'?deviceLabel:views[k])).join('')+'</div><div class="ws-rail-footer">'+nav('ai-config',views['ai-config'])+nav('settings',settingsLabel)+'</div></nav>'+
    '<main class="ws-main" id="workspace-main"><div class="ws-view"></div><div class="ws-device-host" hidden></div></main></div><nav class="ws-dock" aria-label="'+t('手机导航','Mobile navigation')+'">'+dockItems+'</nav>'+
    (standaloneQuick||nativeWorkspace?'':'<button type="button" class="ws-quick-launch"'+orbAttrs+'>'+glassOrb('ws-quick-orb')+'</button>')+
    (standaloneQuick?'':'<dialog id="ws-quick-ai" class="ws-quick-ai" aria-labelledby="ws-quick-title">'+quickHeader+'<div class="ws-quick-content"></div><div class="ws-quick-status" role="status" hidden></div></dialog>')+
    '<div class="ws-toast" role="status" hidden></div>';
  if(!standaloneQuick)mountWorkspaceDrawer(root,t);
  const quickDialog=root.querySelector('.ws-quick-ai');
  const quickContent=quickDialog?.querySelector('.ws-quick-content');
  const quickActions=quickDialog?.querySelector('.ws-quick-actions');
  const orbTrigger=root.querySelector('.ws-quick-launch');
  const phoneDock=matchMedia('(max-width:700px)');
  let quickOpener, closeQuickHost;
  if(orbTrigger){
    mountVoiceOrb(orbTrigger.firstElementChild,'idle',null,null,{followMicrophone:true});
    mountFloatingOrb(orbTrigger,phoneDock);
  }
  const main = root.querySelector('main'), pane = main.querySelector('.ws-view'), deviceHost = main.querySelector('.ws-device-host');
  const capture = standaloneQuick ? null : mountQuickCapture(main,orbTrigger,{
    notify:toast,
    openAssistant:()=>afterInline(()=>{location.hash='assistant';}),
    openArchive(id){
      const url=new URL(location.href);
      if(id)url.searchParams.set('capture',id);
      else url.searchParams.delete('capture');
      history.replaceState(history.state,'',url);
      if(view==='assistant-captures')capture.readDeepLink();
      else afterInline(()=>{location.hash='assistant-captures';});
    }
  });
  const home=createHomeEditor(pane,draw,toast);
  const panel=root.querySelector('.ws-notice-panel'), bell=root.querySelector('[data-work="notifications"]');
  bell.setAttribute('aria-expanded','false');
  const isDevice = () => deviceViews.includes(view);
  function mountFullAssistant(chat){
    pane.replaceChildren(chat.element);
  }
  function getAssistant(){
    return assistant ||= createAssistant({
      onModelSettings(){
        if(standaloneQuick){
          window.open(modelSettingsUrl.href,'_blank','noopener');
          return;
        }
        leaveQuick(()=>{
          if(location.hash===modelSettingsUrl.hash)pane.querySelector('h1')?.focus({preventScroll:true});
          else location.hash=modelSettingsUrl.hash;
        });
      },
      onDictate(){
        leaveQuick(()=>{
          returnToAssistant=true;
          pendingDeviceAction='dictation';
          location.hash='device';
          if(view==='device')deliverDeviceAction();
        });
      },
      onSaveNote:saveAssistantNote,
      onSaveChart(chart){
        saveChart({...chart,id:artifactId('chart'),sample:false,updatedAt:new Date().toISOString()});
        toast(t('图表已保存到本机','Chart saved on this device.'));
      },
      notify:toast
    });
  }
  function showQuick(opener, closeHost){
    if(quickDialog.open)return;
    closeNotices();
    quickOpener=opener;
    closeQuickHost=closeHost;
    const chat=getAssistant();
    chat.setCompact(true);
    quickContent.replaceChildren(chat.element);
    quickDialog.showModal();
    chat.show();
    if(!phoneDock.matches)chat.focusComposer();
    else quickDialog.querySelector('[data-work="quick-close"]').focus({preventScroll:true});
  }
  function closeQuick(restore=true){
    if(!quickDialog?.open)return;
    quickActions.open=false;
    quickDialog.close();
    assistant.setCompact(false);
    if(view==='assistant')mountFullAssistant(assistant);
    else quickContent.replaceChildren();
    if(restore){
      const trigger=quickOpener?.getClientRects().length?quickOpener:orbTrigger;
      trigger?.focus({preventScroll:true});
    }
    quickOpener=null;
    closeQuickHost=null;
  }
  function leaveQuick(next){
    const closeHost=closeQuickHost;
    closeQuick(false);
    if(closeHost)closeHost(next);
    else next();
  }
  quickDialog?.addEventListener('cancel',event=>{
    event.preventDefault();
    if(quickActions.open){
      quickActions.open=false;
      quickActions.querySelector('summary').focus();
    } else closeQuick();
  });
  quickDialog?.addEventListener('click',event=>{
    if(!quickActions.contains(event.target))quickActions.open=false;
    if(event.target!==quickDialog)return;
    const bounds=quickDialog.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)closeQuick();
  });
  const mobileSearch = () => '<label class="ws-home-search">'+glyph('search',18)+'<input type="search" aria-label="'+t('搜索对话、笔记和图表','Search chats, notes and charts')+'" placeholder="'+t('搜索对话、笔记和图表','Search workspace')+'"></label>';
  function headline() {
    if(view==='conversation')return '<h1 class="ws-screen-label" tabindex="-1">'+views.conversation+'</h1>';
    if(view==='overview'){
      const now=new Date();
      return '<div class="ws-head"><div><h1 tabindex="-1" data-greeting>'+overviewGreeting(now)+'</h1><p><time>'+overviewDate.format(now)+'</time></p></div>'+
        (home.editing?'':mobileSearch())+'<div class="ws-home-actions">'+home.toolbar()+'</div></div>';
    }
    const title=isDevice()?deviceLabel:view==='settings'?settingsLabel:views[view];
    const control=view==='note'?action('new-note',glyph('plus',16)+t('新建笔记','New note'),'ws-white'):view==='analysis'?newChart():'';
    return '<div class="ws-head"><div><h1 tabindex="-1">'+title+'</h1></div>'+control+'</div>';
  }
  setInterval(()=>{
    const greeting=pane.querySelector('[data-greeting]');
    if(!greeting)return;
    const now=new Date();
    greeting.textContent=overviewGreeting(now);
    greeting.nextElementSibling.querySelector('time').textContent=overviewDate.format(now);
  },60_000);
  const round = (name,label) => action(name,glyph('arrow-up-right',16),'ws-round',label);
  function counts(){return [
    model.conversations.filter(thread=>thread.messages.some(message=>!message.sample)).length,
    model.notes.filter(note=>!note.sample).length,
    charts.filter(chart=>!chart.sample).length
  ];}
  function catalog() {
    const data = [
      ...model.conversations.map(c=>({kind:'conversation',id:c.id,title:c.title,sub:shortMessage(c),person:c.person,members:c.participants,time:c.messages.at(-1)?.time})),
      ...model.notes.map(n=>({kind:'note',id:n.id,title:n.title,sub:n.body,time:n.updatedAt})),
      ...charts.map(displayChart).map(c=>({kind:'analysis',id:c.id,title:c.title,sub:typeNames[c.type]+' · '+itemCount(c.rows.length),time:c.updatedAt}))
    ];
    return data.sort((a,b)=>(Date.parse(b.time)||0)-(Date.parse(a.time)||0));
  }
  function maskState() {
    if(voice.maskConnected) return t('已连接 · 模拟','Connected · Demo');
    if(voice.maskLink==='reading')return t('连接中','Connecting');
    if(voice.maskLink==='pair')return t('等待配对','Pairing');
    return voice.maskPowerOff?t('已关机','Powered off'):t('未连接','Not connected');
  }
  function outputName(){
    if(voice.outputAvailable===false)return t('输出不可用','Output unavailable');
    return voice.outputLabel||t('系统默认输出','System output');
  }
  function deviceCard() {
    const mic=voice.maskMuted?t('麦克风已静音','Microphone muted'):t('麦克风已开启','Microphone on');
    const mode=voice.mode==='team'?t('团队语音','Team voice'):t('AI 口述','AI dictation');
    const shortMic=voice.maskMuted?t('静音','Muted'):t('开麦','Mic on');
    const shortMode=voice.mode==='team'?t('团队','Team'):t('口述','Dictation');
    const state=maskState();
    const control=voice.maskConnected?t('设备控制','Device controls'):t('连接面罩','Connect mask');
    const output=outputName();
    const preview = action('mask-viewer','<img class="ws-mask-photo" src="assets/mask-cad-preview.webp" alt="" draggable="false">'+
      '<span class="ws-mask-preview-badge" aria-hidden="true">'+glyph('cube',14)+'3D</span>',
      'ws-mask-preview',t('查看面罩 3D 结构','Explore the 3D mask'));
    return '<article class="ws-tile ws-mask-card"><div class="ws-mask-stage">'+preview+'<div class="ws-mask-info">'+
      '<div class="ws-device-caption">'+glyph('device',17)+'<span>'+t('我的设备','My device')+'</span></div>'+
      '<h2>'+t('私密语音面罩','Privacy voice mask')+'</h2>'+
      '<span class="ws-mask-status" data-connected="'+voice.maskConnected+'"><i></i>'+state+'</span>'+
      (voice.maskConnected?'<div class="ws-mask-mic" data-muted="'+voice.maskMuted+'">'+glyph(voice.maskMuted?'mic-off':'mic',14)+
        '<span class="ws-mask-mic-full">'+mic+' · '+mode+'</span><span class="ws-mask-mic-compact">'+shortMic+' · '+shortMode+'</span></div>':'')+
      action(voice.maskConnected?'view:device':'mask:connect','<span class="ws-mask-action-label">'+control+'</span>'+
        '<span class="ws-mask-action-state" aria-hidden="true">'+state+'</span>'+
        glyph(voice.maskConnected?'sliders':'bluetooth',17),'ws-mask-open',control+' · '+state)+
      '</div></div>'+action('audio:output',
        '<span class="ws-output-icon">'+glyph('headphones',21)+'</span><span class="ws-output-name">'+esc(output)+'</span>'+glyph('chevron-right',14),
        'ws-output',t('切换耳机和输出','Switch headphones and output')+' · '+output)+'</article>';
  }
  function inventory() {
    const totals=counts();
    const total=totals.reduce((sum,value)=>sum+value,0);
    return '<article class="ws-tile ws-inventory"><div class="ws-card-head"><h2>'+t('工作记录','Workspace items')+'</h2></div>'+orbit(totals)+metric(total,t('项',total===1?'item':'items'))+'<div class="ws-legend">'+Object.keys(categories).slice(1).map((k,i)=>action('view:'+k,'<i></i>'+categories[k]+' <b>'+metricNumber.format(totals[i])+'</b>')).join('')+'</div></article>';
  }
  function noteCard() {
    const note = catalog().find(r=>r.kind==='note');
    return '<article class="ws-tile ws-paper"><div class="ws-card-head"><h2>'+t('最近笔记','Latest note')+'</h2>'+round(note?'note:'+note.id:'new-note',note?t('打开笔记','Open note'):t('新建笔记','New note'))+'</div>'+
      (note?'<div class="ws-paper-copy"><b>'+esc(note.title)+'</b><p>'+esc(note.sub)+'</p></div>':'')+'</article>';
  }
  function teamCard() {
    const group = model.conversations.find(c=>c.participants?.length);
    if (home.state.team==='thread' && group) {
      const openGroup = 'conversation:'+group.id;
      const link = '<span class="ws-thread-link">'+round(openGroup,t('进入群聊','Open chat')+' · '+group.title)+
        '<i class="ws-dot" data-unread="'+esc(group.id)+'" hidden></i></span>';
      return '<article class="ws-tile ws-team ws-thread'+(group.sample?' ws-thread-photo':'')+'" data-work="'+esc(openGroup)+'"><div class="ws-card-head">'+
        link+'</div><div class="ws-thread-body">'+
        groupAvatars(group.participants)+'<h2>'+esc(group.title)+'</h2></div></article>';
    }
    return '<article class="ws-tile ws-team"><div class="ws-card-head"><h2>'+t('团队成员','Team members')+'</h2>'+round('view:conversation',t('查看全部对话','All chats'))+'</div>'+
      '<div class="ws-team-members">'+model.conversations.filter(c=>!c.participants?.length).slice(0,3).map(c=>
        action('conversation:'+c.id,avatar(c.person)+'<span>'+esc(people[c.person])+'</span>','ws-node',t('和'+people[c.person]+'的对话','Chat with '+people[c.person]))).join('')+'</div></article>';
  }
  const featuredChart=()=>charts.find(c=>!c.sample)||activity[0];
  function chartMetric(chart) {
    const value=chart.activity?chart.rows.reduce((sum,row)=>sum+row.value,0):chart.rows.length;
    const unit=chart.activity?(chart.id==='activity-dictations'?t('段口述',value===1?'dictation':'dictations'):
      t('条消息',value===1?'message':'messages')):t('项数据',value===1?'data point':'data points');
    return metric(value,unit);
  }
  function fitChart(node,chart,animate=false) {
    const viewport={width:node.clientWidth,height:node.clientHeight};
    if(viewport.width>0 && viewport.height>60)node.innerHTML=renderChart(chart,{viewport,animate});
  }
  function featured() {
    const raw = featuredChart();
    if (!raw) return '<article class="ws-tile ws-feature"><h2>'+t('我的分析','My charts')+'</h2><p>'+(chartError?t('本机图表暂时无法读取。','Saved charts could not be loaded.'):t('用自己的数据制作第一张图表。','Create a chart with your own data.'))+'</p>'+newChart()+'</article>';
    const chart = displayChart(raw);
    const chartLabel=t('图表类型','Chart type');
    const options='<button type="button" data-work="chart-options" class="ws-chart-options" aria-expanded="false" aria-controls="ws-feature-chart-types" aria-label="'+chartLabel+'" title="'+chartLabel+'">'+glyph('sliders',18)+'</button>';
    return '<article class="ws-tile ws-feature"><div class="ws-card-head"><h2>'+esc(chart.title)+'</h2>'+round('analysis:'+chart.id,t('查看当前分析','View featured chart'))+'</div>'+chartMetric(chart)+'<div class="ws-feature-chart">'+renderChart(raw)+'</div><div class="ws-chart-tools">'+options+'<div id="ws-feature-chart-types" class="ws-chart-switch" role="group" aria-label="'+chartLabel+'">'+Object.entries(typeNames).map(([k,n])=>'<button data-work="type:'+k+'" aria-pressed="'+(k===chart.type)+'" aria-label="'+n+'" title="'+n+'"'+(canUseChart(k,chart.rows)?'':' disabled')+'>'+chartGlyph(k,15)+'</button>').join('')+'</div></div></article>';
  }
  function row(r) {
    const lead = r.kind==='conversation'?(r.members?.length?groupAvatars(r.members):avatar(r.person)):'<i class="ws-file ws-file-'+r.kind+'">'+glyph(r.kind,17)+'</i>';
    const time=relativeDate(r.time);
    return action(r.kind+':'+r.id,lead+'<span class="ws-rtext"><b>'+esc(r.title)+'</b></span><time>'+time+'</time>','ws-row',[r.title,categories[r.kind],time].filter(Boolean).join(' · '));
  }
  function results() {
    const q=query.trim().toLocaleLowerCase();
    const matching=catalog().filter(r=>(filter==='all'||filter===r.kind) && (!q || (r.title+' '+r.sub).toLocaleLowerCase().includes(q)));
    const listLimit=(phoneDock.matches?5:3)+expandedResults;
    return matching.slice(0,listLimit).map(row).join('')+(matching.length>listLimit?action('more',t('显示更多','Show more'),'ws-more'):'') || '<p class="ws-empty">'+t('没有找到相应记录。','No matching items.')+'</p>';
  }
  function recent() {
    return '<section class="ws-tile ws-recent"><div class="ws-card-head"><h2>'+t('最近工作','Recent work')+'</h2><label class="ws-search">'+glyph('search',14)+'<input type="search" aria-label="'+t('搜索工作记录','Search recent work')+'" placeholder="'+t('搜索记录','Search')+'" value="'+esc(query)+'"></label></div><div class="ws-tabs" aria-label="'+t('工作分类','Filter work')+'">'+Object.entries(categories).map(([k,n])=>'<button data-work="filter:'+k+'" aria-pressed="'+(k===filter)+'">'+n+'</button>').join('')+'</div><div class="ws-results">'+results()+'</div></section>';
  }
  function shelf() {
    return '<section class="ws-tile ws-shelf"><div class="ws-card-head"><h2>'+t('图表库','Your charts')+'</h2>'+round('view:analysis',t('查看分析图表','View charts'))+'</div>'+charts.slice(0,3).map(c=>action('analysis:'+c.id,'<span class="ws-mini-chart" aria-hidden="true">'+renderChart(c,{compact:true})+'</span><span>'+esc(displayChart(c).title)+'</span>','ws-shelf-row')).join('')+action('new-chart',glyph('plus',15)+t('新建图表','New chart'),'ws-shelf-add')+'</section>';
  }
  function assistantCard() {
    return '<article class="ws-tile ws-assistant"><div class="ws-card-head"><h2>Sotto AI</h2></div><div class="ws-ai-links">'+
      action('assistant:chart',glyph('analysis',17)+t('生成图表','Create chart'),'ws-ai-link')+
      action('assistant:draft',glyph('note',17)+t('整理草稿','Polish draft'),'ws-ai-link')+'</div></article>';
  }
  function matchesWorkgroup(chat, id) {
    return id==='all' || (chat.workgroupId || 'unassigned')===id;
  }
  function visibleChats() {
    return model.conversations.filter(chat=>matchesWorkgroup(chat,workgroupFilter));
  }
  function chatList() {
    const selectedGroup=model.workgroups.find(group=>group.id===workgroupFilter);
    const manage=t('管理工作组','Manage workgroup');
    const create=t('新建工作组','New workgroup');
    const toolbar='<div class="wg-toolbar"><h2>'+t('会话','Chats')+'</h2><div class="wg-actions-row">'+
      (selectedGroup?action('workgroup-edit:'+selectedGroup.id,glyph('sliders',17),'wg-icon',manage):'')+
      action('workgroup-new',glyph('folder-plus',17)+'<span>'+create+'</span>','wg-new',create)+'</div></div>';
    const toggle=(id,label,folder)=>'<button type="button" class="wg-filter" data-work="workgroup-filter:'+esc(id)+
      '" aria-pressed="'+(workgroupFilter===id)+'">'+(folder?glyph('folder',14):'')+'<span>'+esc(label)+'</span></button>';
    const filters=model.workgroups.length?'<div class="wg-filters" role="group" aria-label="'+t('按工作组筛选','Filter by workgroup')+'">'+
      toggle('all',t('全部','All'))+model.workgroups.map(group=>toggle(group.id,group.name,true)).join('')+
      toggle('unassigned',unassignedLabel)+'</div>':'';
    const rows=visibleChats().sort((a,b)=>Date.parse(b.messages.at(-1)?.time)-Date.parse(a.messages.at(-1)?.time)).map(c=>{
      const group=c.participants?.length>0;
      const line=group?c.title:people[c.person]||c.title;
      return action('conversation:'+c.id,'<span class="ws-chat-photo">'+(group?groupAvatars(c.participants):avatar(c.person))+'<i class="ws-dot" data-unread="'+esc(c.id)+'" hidden></i></span><span class="ws-chat-copy"><b>'+esc(line)+'</b><small>'+esc(shortMessage(c))+'</small></span><time>'+relativeDate(c.messages.at(-1)?.time)+'</time>','ws-chat-row',line);
    }).join('');
    const empty=selectedGroup&&!wideChat.matches
      ?t('从「全部」打开会话，再从右上角菜单移动。','Open a chat from All, then use the top-right menu to move it.')
      :t('暂时没有会话','No chats yet');
    return '<section class="ws-inbox" aria-label="'+t('会话列表','Conversation list')+'">'+toolbar+filters+
      (rows||'<p class="wg-empty">'+empty+'</p>')+'</section>';
  }
  function library() {
    if(view==='conversation')return chatList();
    if(view==='analysis')return usageMetrics()+'<section class="ws-library">'+[...activity,...charts].map(c=>{
      const chart=displayChart(c);
      const source=c.sample?t('示例 · ','Sample · '):'';
      return action('analysis:'+c.id,'<div class="ws-card-head"><h2>'+esc(chart.title)+'</h2>'+glyph('arrow-up-right',17)+'</div>'+chartMetric(chart)+'<div class="ws-thumb">'+renderChart(c,{compact:true})+'</div><footer>'+source+typeNames[c.type]+'</footer>','ws-lib-card ws-chart-item');
    }).join('')+'</section>';
    return '<section class="ws-library">'+catalog().filter(r=>r.kind==='note').map(r=>action('note:'+r.id,'<div class="ws-card-head"><i class="ws-file ws-file-note">'+glyph('note',18)+'</i>'+glyph('arrow-up-right',16)+'</div><h2>'+esc(r.title)+'</h2><p>'+esc(r.sub)+'</p><footer>'+relativeDate(r.time)+'</footer>','ws-lib-card')).join('')+action('new-note',glyph('plus',25)+'<b>'+t('新建笔记','New note')+'</b>','ws-lib-add')+'</section>';
  }
  function openDevice() {
    if(!deviceFrame) {
      deviceFrame = document.createElement('iframe');
      const target = new URL('voice.html', location.href);
      target.search = location.search;
      target.searchParams.set('embed','1');
      target.searchParams.set('lang',language);
      target.hash = view;
      deviceFrame.title = deviceLabel;
      deviceFrame.allow = 'microphone; autoplay; clipboard-write; speaker-selection';
      deviceFrame.addEventListener('load',deliverDeviceAction);
      deviceFrame.src = target;
      deviceHost.append(deviceFrame);
    } else if(deviceFrame.contentWindow.location.pathname.endsWith('voice.html') && deviceFrame.contentWindow.location.hash!=='#'+view) {
      const address=new URL('#'+view,deviceFrame.contentWindow.location.href);
      deviceFrame.contentWindow.location.replace(address.href);
    }
    deliverDeviceAction();
  }
  function deliverDeviceAction() {
    if(view!=='device'||!pendingDeviceAction)return;
    const child=deviceFrame?.contentWindow;
    const choice=pendingDeviceAction;
    const act=choice==='connect'?child?.sottoVoiceOpenConnect
      :choice==='dictation'?child?.sottoVoiceOpenDictation
      :choice==='dictation-toggle'?child?.sottoVoiceToggleDictation:child?.sottoVoiceOpenAudio;
    if(!act)return;
    pendingDeviceAction=null;act(choice);
  }
  if(nativeWorkspace)window.sottoToggleDictation=()=>{
    returnToAssistant=false;
    pendingDeviceAction='dictation-toggle';
    if(view==='device')deliverDeviceAction();
    else location.hash='device';
  };
  function afterInline(next) {
    const host=pane.querySelector('.ws-chat-detail');
    if(!host?.querySelector('dialog[open]') || !closeInline){closeInline=null;next();return;}
    closeInline(()=>{closeInline=null;next();});
  }
  function selectChat(id) {
    const host=pane.querySelector('.ws-chat-detail');
    if(!host)return;
    selectedChat=id;
    const row=pane.querySelector('.ws-chat-row[data-work="'+CSS.escape('conversation:'+id)+'"]');
    for(const item of pane.querySelectorAll('.ws-chat-row')) {
      if(item===row)item.setAttribute('aria-current','true');
      else item.removeAttribute('aria-current');
    }
    closeInline=openContent('conversation',id,row,()=>{model=displayedContent();draw();},host,'',askAboutChat);
  }
  function selectVisibleChat() {
    const visible=visibleChats();
    const current=visible.find(chat=>chat.id===selectedChat);
    if(current && pane.querySelector('.wc-inline[open]'))return;
    const next=current || visible.find(chat=>chat.participants?.length) || visible[0];
    afterInline(()=>{
      if(next)selectChat(next.id);
      else {
        selectedChat=null;
        const detail=pane.querySelector('.ws-chat-detail');
        if(detail)detail.innerHTML='<p class="wg-empty">'+
          t('从「全部」打开会话，再点文件夹图标即可移动。','Open a chat from All, then use the folder icon to move it.')+'</p>';
      }
    });
  }
  function focusWork(actionName) {
    const target=pane.querySelector('[data-work="'+CSS.escape(actionName)+'"]');
    target?.focus({preventScroll:true});
    if(target?.matches('.wg-filter'))target.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function saveChatList() {
    try { localStorage.setItem(chatListKey,JSON.stringify({width:chatListWidth,collapsed:chatListCollapsed})); }
    catch {}
  }
  function mountChatSplit(layout) {
    const index=layout.querySelector('.ws-chat-index');
    const toggle=layout.querySelector('.ws-chat-list-toggle');
    const divider=layout.querySelector('.ws-chat-divider');
    const controller=new AbortController();
    const minimum=()=>layout.clientWidth<500?152:180;
    const maximum=()=>Math.max(minimum(),Math.min(420,layout.clientWidth-320-(divider.offsetWidth||12)));
    const current=()=>Math.min(maximum(),Math.max(minimum(),chatListWidth));
    function syncWidth(){layout.style.setProperty('--ws-chat-list-width',current()+'px');}
    const syncDivider=mountPanelResize(divider,{minimum,maximum,current,signal:controller.signal,
      change(width){chatListWidth=width;syncWidth();},commit:saveChatList});
    function refreshWidth(){syncWidth();syncDivider();}
    function syncVisibility(){
      const label=chatListCollapsed?t('展开会话列表','Show conversation list'):t('收起会话列表','Hide conversation list');
      layout.toggleAttribute('data-chat-list-collapsed',chatListCollapsed);
      index.hidden=chatListCollapsed;
      divider.hidden=chatListCollapsed;
      toggle.setAttribute('aria-expanded',String(!chatListCollapsed));
      toggle.setAttribute('aria-label',label);
      toggle.title=label;
      toggle.innerHTML=glyph(chatListCollapsed?'panelExpand':'panelCollapse',18);
      refreshWidth();
    }
    syncVisibility();
    const observer=new ResizeObserver(refreshWidth);
    observer.observe(layout);
    return {
      toggle(){chatListCollapsed=!chatListCollapsed;syncVisibility();saveChatList();},
      dispose(){observer.disconnect();controller.abort();}
    };
  }
  function draw() {
    activity=workspaceActivity(model);
    try {
      const style=localStorage.getItem(activityStyleKey);
      if(Object.hasOwn(typeNames,style)&&canUseChart(style,activity[0].rows))activity[0].type=style;
    } catch {}
    chartObserver?.disconnect();chartObserver=null;
    closeSettings?.();closeSettings=null;
    if(!isDevice()&&!deviceHost.hidden)deviceFrame?.contentWindow?.sottoVoiceLeave?.();
    deviceHost.hidden=!isDevice();
    const validWorkgroup=workgroupFilter==='all'||workgroupFilter==='unassigned'||model.workgroups.some(group=>group.id===workgroupFilter);
    if(!validWorkgroup||!model.workgroups.length)workgroupFilter='all';
    const inbox=pane.querySelector('.ws-inbox');
    const active=document.activeElement;
    const listFocus=inbox?.contains(active)?active.dataset.work:null;
    const scrollLeft=inbox?.querySelector('.wg-filters')?.scrollLeft || 0;
    root.dataset.view=view;
    if(chatSplit && (view!=='conversation'||!wideChat.matches)){
      chatSplit.dispose();chatSplit=null;
    }
    if(view==='assistant'){
      const chat=getAssistant();
      if(!quickDialog?.open&&!pane.contains(chat.element)){
        if(standaloneQuick){
          chat.setCompact(true);
          pane.innerHTML=quickHeader;
          pane.append(chat.element);
        } else mountFullAssistant(chat);
        chat.show();
      }
    } else if(view==='assistant-captures'){
      pane.innerHTML=aiWorkspaceNav(view)+'<div class="set-grid ws-ai-config"><section class="set-section set-profiles ai-workspace-panel capture-archive"></section></div>';
      closeSettings=capture.mountArchive(pane.querySelector('.capture-archive'));
    } else if(Object.hasOwn(aiWorkspaceViews,view)&&view!=='ai-config'){
      pane.innerHTML=aiWorkspaceNav(view)+'<div class="set-grid ws-ai-config"><section class="set-section set-profiles ai-workspace-panel"></section></div>';
      closeSettings=mountAIWorkspace(pane.querySelector('.ai-workspace-panel'),view,{
        startChat(options){openAssistantPage('',{options});},
        askAboutResult(text){openAssistantPage(text);},
        notify:toast,
      });
    } else if(view==='conversation' && wideChat.matches) {
      const layout=pane.querySelector('.ws-split');
      if(layout) {
        layout.querySelector('.ws-chat-index').innerHTML=chatList();
        const row=[...layout.querySelectorAll('.ws-chat-row')].find(b=>b.dataset.work==='conversation:'+selectedChat);
        row?.setAttribute('aria-current','true');
      } else {
        pane.innerHTML=headline()+'<div class="ws-split">'+
          '<button type="button" class="ws-chat-list-toggle" data-work="chat-list-toggle" aria-controls="ws-chat-index"></button>'+
          '<div class="ws-chat-index" id="ws-chat-index">'+chatList()+'</div>'+
          '<div class="ws-chat-divider" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="ws-chat-index" aria-label="'+t('会话列表','Conversation list')+'"></div>'+
          '<div class="ws-chat-detail"></div></div>';
        chatSplit=mountChatSplit(pane.querySelector('.ws-split'));
      }
      selectVisibleChat();
    } else {
      const dashboard=()=>home.render({mask:deviceCard,feature:featured,primary:home.state.primary==='note'?noteCard:inventory,team:teamCard,assistant:assistantCard,recent,shelf,usage:renderTokenUsage});
      const page=isDevice()?'':view==='settings'?settingsPage():view==='ai-config'?aiConfigPage():
        view==='overview'?'<section class="ws-home-matches" hidden aria-live="polite"></section>'+dashboard():library();
      pane.innerHTML=view==='ai-config'?aiWorkspaceNav(view)+page:headline()+page;
      if(view==='settings')closeSettings=mountSettings(pane,setLanguage);
      if(view==='ai-config')closeSettings=mountAIConfig(pane);
      if(view==='analysis')closeSettings=mountUsageMetrics(pane.querySelector('[data-usage-metrics]'));
    }
    if(view==='conversation'){
      const tabs=pane.querySelector('.wg-filters');
      if(tabs)tabs.scrollLeft=scrollLeft;
      if(listFocus)focusWork(listFocus);
    }
    if(isDevice())openDevice();
    const chartBox=pane.querySelector('.ws-feature-chart');
    if(chartBox){
      let first=true;
      chartObserver=new ResizeObserver(()=>{
        if(!chartBox.isConnected)return;
        fitChart(chartBox,featuredChart(),first);first=false;
      });
      chartObserver.observe(chartBox);
    }
    const selected = isDevice() ? 'device' : Object.hasOwn(aiWorkspaceViews,view)&&view!=='ai-config' ? 'assistant' : view;
    for(const b of root.querySelectorAll('.ws-nav[data-work^="view:"],.ws-quick-menu [data-work^="view:"]')) {
      if(b.dataset.work==='view:'+selected)b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    }
    updateUnread();
  }
  function syncPaletteButtons() {
    for(const item of root.querySelectorAll('[data-preview-palette]'))item.setAttribute('aria-pressed',String(item.dataset.previewPalette===currentPalette()));
  }
  function updateUnread() {
    unread=getUnreadSummary();
    for(const dot of root.querySelectorAll('[data-unread]')){
      const count=dot.dataset.unread==='all'?unread.totalUnread:unread.byConversation[dot.dataset.unread]||0;
      dot.hidden=!count;
      const button=dot.closest('button');
      if(button){
        if(!button.dataset.baseLabel)button.dataset.baseLabel=button.getAttribute('aria-label')||button.textContent.trim();
        button.setAttribute('aria-label',button.dataset.baseLabel+(count?t('，'+count+' 条未读',', '+count+' unread'):''));
      }
    }
    if(!panel.hidden)renderNotices();
  }
  function renderNotices(){
    const chats=displayedContent().conversations.filter(c=>unread.byConversation[c.id]).sort((a,b)=>Date.parse(b.messages.at(-1)?.time)-Date.parse(a.messages.at(-1)?.time));
    panel.innerHTML='<h2>'+t('通知','Notifications')+'</h2>'+(chats.length?chats.map(c=>action('unread:'+c.id,
      (c.participants?groupAvatars(c.participants):avatar(c.person))+'<span><b>'+esc(c.title)+'</b><small>'+esc(shortMessage(c))+'</small></span><i>'+unread.byConversation[c.id]+'</i>','ws-notice-row')).join(''):
      '<p>'+t('没有未读消息','No unread messages')+'</p>');
  }
  function closeNotices(focus=false){
    panel.hidden=true;bell.setAttribute('aria-expanded','false');if(focus)bell.focus();
  }
  function setLanguage(next) {
    if(next===language)return;
    if(deviceFrame?.contentWindow?.sottoVoiceBusy?.()){
      const url=new URL(location.href);url.searchParams.set('lang',next);
      window.open(url,'_blank','noopener');
      const select=pane.querySelector('#ws-setting-lang');if(select)select.value=language;
    } else afterInline(()=>switchLanguage(next));
  }
  function toast(message) {
    const status=root.querySelector('.ws-toast');
    const quickStatus=quickDialog?.querySelector('.ws-quick-status');
    const el=quickDialog?.open?quickStatus:status;
    status.hidden=true;
    if(quickStatus)quickStatus.hidden=true;
    el.textContent=message; el.hidden=false;clearTimeout(timer);
    timer=setTimeout(()=>el.hidden=true,3300);
  }
  function saveChart(next,keepOrder=false) {
    if(chartError) {toast(t('无法读取已有图表，请检查浏览器存储。','Saved charts could not be read. Check browser storage.')); throw Error(t('无法保存到本机','Could not save on this device.'));}
    try {
      const latest=loadCharts();
      const items=keepOrder ? latest.map(c=>c.id===next.id?next:c) : [next,...latest.filter(c=>c.id!==next.id)];
      localStorage.setItem(chartKey, JSON.stringify(items));
      charts=items;
    } catch {toast(t('保存失败，请检查浏览器存储。','Could not save. Check browser storage.'));throw Error(t('无法保存到本机','Could not save on this device.'));}
  }
  function artifactId(prefix) {
    return prefix+'-'+(globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  }
  async function saveAssistantNote(body,chosenModel) {
    const title=body.split('\n').map(line=>line.replace(/^#+\s*/,'').trim()).find(Boolean)?.slice(0,48) || views.note;
    await changeContent(data=>data.notes.unshift({
      id:artifactId('note'),title,body,model:chosenModel,updatedAt:new Date().toISOString(),
    }),snapshot=>{model=presentContent(snapshot);});
    toast(t('已存为笔记','Saved to Notes.'));
  }
  function loadAssistantDraft({text,keepThread,files,options}) {
    if(keepThread)assistant.prefill(text);
    else assistant.startWith(text,files,options);
  }
  function openAssistantPage(text,{keepThread=false,files=[],options}={}) {
    const draft={text,keepThread,files,options};
    if(view==='assistant'){
      loadAssistantDraft(draft);
      return;
    }
    afterInline(()=>{
      pendingAssistant=draft;
      location.hash='assistant';
    });
  }
  function askAboutChat(context) {
    const prompt=context.task==='action_items'
      ? t('从下面的对话提取待办。只在原文明确时写出负责人和日期。','Extract action items from the chat below. Include owners and dates when stated.')
      : t('请润色这段对话，保留原意和关键细节。','Polish this message while preserving its meaning and key details.');
    openAssistantPage(prompt+'\n\n'+context.text);
  }
  function edit(chart,trigger) {
    editAnalysis(chart,data=>{
      const id=chart&&!chart.activity?chart.id:'chart-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
      saveChart({...data,id,sample:false,updatedAt:new Date().toISOString()});
      draw(); toast(t('分析已保存到本机','Chart saved on this device.'));
    },trigger,{notes:model.notes,charts:[...activity,...charts]});
    restoreTrigger(trigger);
  }
  function restoreTrigger(trigger) {
    const actionName=trigger.dataset.work;
    document.querySelector('dialog:modal')?.addEventListener('close',()=>{
      if (!trigger.isConnected && !document.querySelector('dialog:modal')) {
        const match=[...root.querySelectorAll('[data-work="'+CSS.escape(actionName)+'"]')].find(el=>el.getClientRects().length>0);
        (match || main.querySelector('h1'))?.focus({preventScroll:true});
      }
    },{once:true});
  }
  function handle(event) {
    const button=event.target.closest('[data-work]'); if (!button) return;
    const [actionName,id]=button.dataset.work.split(':');
    if(actionName==='chat-list-toggle'){chatSplit?.toggle();return;}
    if(actionName==='quick-ai'){
      closeNotices();
      capture.openManual();
      return;
    }
    if(actionName==='quick-close'){
      if(standaloneQuick)nativeQuick?.postMessage('close');
      else closeQuick();
      return;
    }
    if(actionName==='quick-new'){getAssistant().newChat();return;}
    if(actionName==='quick-expand'){
      leaveQuick(()=>{
        if(view==='assistant')assistant.focusComposer();
        else afterInline(()=>{location.hash='assistant';});
      });
      return;
    }
    const fromOrbMenu=quickActions?.contains(button);
    if(fromOrbMenu&&actionName!=='assistant')closeQuick(true);
    if(actionName==='orb-style'){openOrbPicker(fromOrbMenu?orbTrigger:button);return;}
    if(actionName==='capture-page'){capture.openPage({anchor:orbTrigger});return;}
    if(actionName==='notifications'){
      if(!panel.hidden){closeNotices();return;}
      renderNotices();panel.hidden=false;bell.setAttribute('aria-expanded','true');return;
    }
    if(actionName==='palette'){selectPalette(id);syncPaletteButtons();return;}
    if(actionName==='mask-viewer'){openMaskViewer();restoreTrigger(button);return;}
    if(actionName==='audio'||actionName==='mask'||actionName==='voice'){
      pendingDeviceAction=id;
      if(view==='device')openDevice();else afterInline(()=>{location.hash='device';});
      return;
    }
    if(actionName==='view') {
      if(view!==id && (id==='settings'||Object.hasOwn(views,id)||Object.hasOwn(aiWorkspaceViews,id)||deviceViews.includes(id)))afterInline(()=>{location.hash=id;});
      else if(isDevice())window.scrollTo(0,0);
      return;
    }
    if(actionName==='language'){setLanguage(language==='en'?'zh':'en');return;}
    if(actionName==='workgroup-filter'){
      if(workgroupFilter===id)return;
      const apply=()=>{workgroupFilter=id;draw();focusWork(button.dataset.work);};
      const current=model.conversations.find(chat=>chat.id===selectedChat);
      if(current&&!matchesWorkgroup(current,id))afterInline(apply);
      else apply();
      return;
    }
    if(actionName==='workgroup-new'||actionName==='workgroup-edit'){
      openWorkgroupDialog(button,{groupId:id,onChange:(snapshot,{created,removed,groupId,warning})=>{
        model=presentContent(snapshot);
        if(created)workgroupFilter=groupId;
        if(removed)workgroupFilter='all';
        draw();
        if(view==='conversation'){
          const target=model.workgroups.length?'workgroup-filter:'+workgroupFilter:'workgroup-new';
          focusWork(target);
        }
        if(warning)toast(warning);
      }});
      return;
    }
    if(actionName==='unread'||actionName==='conversation'){
      closeNotices();
      const chat=model.conversations.find(record=>record.id===id);
      if(chat&&!matchesWorkgroup(chat,workgroupFilter)){
        if(view==='conversation'&&wideChat.matches){
          afterInline(()=>{workgroupFilter='all';selectedChat=id;draw();});
          return;
        }
        workgroupFilter='all';
        selectedChat=id;
        if(view==='conversation')draw();
      }
      if(view!=='conversation'){
        pendingChat=id;selectedChat=id;location.hash='conversation';return;
      }
      if(pane.querySelector('.ws-chat-detail')){
        const showingConversation=pane.querySelector('.wc-inline[open] .wc-layout[data-kind="conversation"]');
        if(selectedChat!==id || !showingConversation)afterInline(()=>selectChat(id));
      } else {
        selectedChat=id;
        const trigger=pane.querySelector('[data-work="'+CSS.escape('conversation:'+id)+'"]')||button;
        openContent('conversation',id,trigger,()=>{model=displayedContent();draw();},null,'',askAboutChat,showQuick);
      }
      return;
    }
    if(actionName==='filter') {
      if(id===filter)return;
      const tabs=button.parentElement, old=tabs.querySelector('[aria-pressed=true]');
      filter=id;expandedResults=0;const from=old.getBoundingClientRect();old.setAttribute('aria-pressed','false');button.setAttribute('aria-pressed','true');
      moveIndicator(tabs,from,button);
      const list=main.querySelector('.ws-results');list.innerHTML=results();animateElement(list,[{opacity:.3},{opacity:1}]);return;
    }
    if(actionName==='more'){expandedResults+=8;main.querySelector('.ws-results').innerHTML=results();return;}
    if(actionName==='chart-options'){
      button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'));
      return;
    }
    if(actionName==='type'){
      const options=button.parentElement.previousElementSibling;
      if(options?.getAttribute('aria-expanded')==='true'){
        options.setAttribute('aria-expanded','false');
        options.focus({preventScroll:true});
      }
      let chart=featuredChart();
      if(!chart||chart.type===id||!Object.hasOwn(typeNames,id)||!canUseChart(id,chart.rows))return;
      chart={...chart,type:id};
      if(chart.activity){
        activity[0]=chart;
        try{localStorage.setItem(activityStyleKey,id);}catch{}
      }else{
        try{saveChart(chart,true);}catch{return;}
      }
      const el=main.querySelector('.ws-feature-chart');
      fitChart(el,chart,true);animateElement(el,[{opacity:.3},{opacity:1}]);
      const shelfRow=main.querySelector('.ws-shelf-row[data-work="'+CSS.escape('analysis:'+chart.id)+'"]');
      if(shelfRow)shelfRow.querySelector('.ws-mini-chart').innerHTML=renderChart(chart,{compact:true});
      const list=main.querySelector('.ws-results');if(list)list.innerHTML=results();
      for(const b of button.parentElement.children)b.setAttribute('aria-pressed',String(b===button));return;
    }
    if(actionName==='analysis'||actionName==='new-chart'){ edit([...activity,...charts].find(c=>c.id===id)||null,button);return; }
    if(actionName==='assistant'){
      if(id==='workspace'){
        const files=workspaceActivity(model).map(chart=>({
          name:chart.title+'.json',
          text:JSON.stringify(chart.rows.map(({label,value})=>({[t('日期','Date')]:label,[t('条数','Count')]:value}))),
        }));
        leaveQuick(()=>openAssistantPage(t('请分析附件中的近七天活动，给出趋势和一张图表。','Analyze the attached activity counts from the last seven days and make a chart.'),{files}));
        return;
      }
      openAssistantPage(id==='chart'
        ? t('请用我添加的数据文件制作图表，并说明结论。','Visualize the attached data and explain the findings.')
        : t('请整理下面的草稿，保留原意和关键细节。\n\n','Polish the draft below while preserving its meaning and key details.\n\n'));
      return;
    }
    if(['new-note','note'].includes(actionName)){
      openContent(actionName==='new-note'?'note':actionName,id||null,button,()=>{
        model=displayedContent(); draw();
      });
      restoreTrigger(button);
    }
  }
  root.addEventListener('click',handle);
  document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!e.target.closest('.ws-notifications'))closeNotices();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();closeNotices(true);}});
  document.addEventListener('focusin',e=>{if(!panel.hidden&&!e.target.closest('.ws-notifications'))closeNotices();});
  root.addEventListener('input',event=>{
    if(event.target.matches('.ws-home-search input')){
      const term=event.target.value.trim().toLocaleLowerCase();
      const matches=pane.querySelector('.ws-home-matches');
      matches.hidden=!term;
      matches.innerHTML=term?(catalog().filter(r=>(r.title+' '+r.sub).toLocaleLowerCase().includes(term)).map(row).join('')||'<p class="ws-empty">'+t('没有找到相应记录。','No matching items.')+'</p>'):'';
      return;
    }
    if(!event.target.matches('.ws-search input'))return;
    query=event.target.value;expandedResults=0;main.querySelector('.ws-results').innerHTML=results();
  });
  window.addEventListener('storage',event=>{
    if(event.key===chartKey)refreshCharts();
    else if(event.key===historyKey||event.key===activityStyleKey){if(view!=='overview'&&view!=='analysis')return;}
    else if(event.key==='nearvoice.workspace.content.v1')model=displayedContent();
    else if(event.key===null){refreshCharts();model=displayedContent();home.sync(null);syncPaletteButtons();}
    else if(event.key===paletteKey){syncPaletteButtons();return;}
    else if(home.sync(event.key)){if(view!=='overview')return;}
    else return;
    if(!isDevice()&&view!=='settings'&&!Object.hasOwn(aiWorkspaceViews,view)&&!home.editing)draw();
  });
  window.addEventListener(tokenUsageChangeEvent,()=>refreshTokenUsage(pane));
  window.addEventListener(unreadChangeEvent,updateUnread);
  subscribeVoiceAudioStatus(status=>{
    voice=status;
    const slot=pane.querySelector('[data-widget="mask"] .wh-content');
    if(!slot||home.editing)return;
    const active=document.activeElement, focusAction=slot.contains(active)&&active.dataset.work;
    slot.innerHTML=deviceCard();
    if(focusAction)slot.querySelector('[data-work="'+CSS.escape(focusAction)+'"]')?.focus({preventScroll:true});
  });
  window.addEventListener('hashchange',()=>{
    if(standaloneQuick)return;
    closeQuick(false);
    const destination=route();
    if(destination===view)return;
    const hasInline=Boolean(pane.querySelector('.ws-chat-detail dialog[open]'));
    if(hasInline)history.replaceState(null,'','#'+view);
    afterInline(()=>{
      if(hasInline)history.replaceState(null,'','#'+destination);
      if(view==='overview')home.leave();
      if(isDevice() && !(destination==='device' && pendingDeviceAction==='dictation'))returnToAssistant=false;
      if(destination!=='device')pendingDeviceAction=null;
      closeNotices();
      routeMotion?.cancel();
      view=destination;draw();window.scrollTo(0,0);
      main.querySelector('h1')?.focus({preventScroll:true});
      if(destination==='assistant' && pendingAssistant){
        loadAssistantDraft(pendingAssistant);
        pendingAssistant=null;
      }
      if(destination==='conversation'&&pendingChat&&!wideChat.matches)pane.querySelector('[data-work="'+CSS.escape('conversation:'+pendingChat)+'"]')?.click();
      pendingChat=null;
      routeMotion=animateElement(isDevice()?main:pane,[{opacity:.82},{opacity:1}],{duration:150});
    });
  });
  wideChat.addEventListener('change',()=>{if(view==='conversation')afterInline(draw);});
  window.addEventListener('message',event=>{
    if(!deviceFrame || event.origin!==location.origin || event.source!==deviceFrame.contentWindow)return;
    const data=event.data;
    if(pendingDeviceAction)deliverDeviceAction();
    if(data?.type==='sotto-device-mask-viewer' && view==='device' && !document.querySelector('.ws-mask-viewer[open]')) {
      openMaskViewer(deviceFrame.contentDocument?.querySelector('.ws-mask-preview'));
    }
    if(data?.type==='sotto-dictation-draft' && isDevice() && typeof data.text==='string' && data.text.trim()){
      const keepThread=returnToAssistant;
      returnToAssistant=false;
      openAssistantPage(keepThread ? data.text : t('请整理下面的口述，保留原意。\n\n','Polish the dictation below while preserving its meaning.\n\n')+data.text,{keepThread});
    }
    if(data?.type==='sotto-device-size' && Number.isFinite(data.height) && data.height>0)deviceFrame.style.height=Math.ceil(data.height)+'px';
    if(data?.type==='sotto-device-route' && isDevice() && deviceViews.includes(data.route) && view!==data.route
       && deviceFrame.contentWindow.location.hash==='#'+data.route){
      history.replaceState(null,'','#'+data.route);view=data.route;
    }
  });
  draw();
  if(chartError)toast(t('无法读取本机保存的图表，请检查浏览器存储。','Saved charts could not be loaded.'));
}
