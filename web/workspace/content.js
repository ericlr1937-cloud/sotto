import { icon } from '../icons.js';
import { modelFetch, setupPairing } from '../pairing.js';
import { openPanel, closePanel, animateElement } from '../pulse/motion.js';
import { language, locale, peopleNames, t } from './locale.js';
import { rememberModelProviders, remoteModelProvider, remoteModelErrors, showTextModels, textModelLabel } from './text-models.js';
import {openWorkgroupDialog} from './workgroups.js';
import { authorPerson, change, contentKey, getStorageWarning, getUnreadMessageIds, isOwnMessage, loadContent,
  markMessagesRead, presentMessage, presentNote, presentConversation, receiveSampleMessage, uid, unreadChangeEvent } from './content-data.js';

export { getUnreadSummary, loadContent, presentContent, receiveMessage, unreadChangeEvent } from './content-data.js';

const stamp = () => new Date().toISOString();
let activeModal, activeInline;
const conversationViews = new Map();
const conversationSends = new Map();
const draftKey = id => 'nearvoice.workspace.chat.draft.v1:'+id;

function readDraft(id) {
  try { return sessionStorage.getItem(draftKey(id)) ?? ''; }
  catch { return conversationViews.get(id)?.text ?? ''; }
}

function writeDraft(id, text) {
  try {
    if (text) sessionStorage.setItem(draftKey(id),text);
    else sessionStorage.removeItem(draftKey(id));
  } catch {}
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function glyph(name, size=18) {
  const span = el('span','wc-icon');
  span.innerHTML = icon(name,size);
  return span;
}
const moreGlyph='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="13" cy="8" r="1.2"/></svg>';

function button(text, act, cls='wc-button', symbol) {
  const control = el('button',cls);
  control.type='button';
  if (symbol) control.append(glyph(symbol,16));
  control.append(document.createTextNode(text));
  control.addEventListener('click',act);
  return control;
}
function field(label, control) {
  const wrap=el('label','wc-field');
  wrap.append(el('span','',label),control);
  return wrap;
}
function avatar(index) {
  const image=el('img','wc-avatar');
  image.src=new URL('../assets/avatar-'+(index+1)+'.webp',import.meta.url).href;
  image.alt='';
  return image;
}
const displayTime = time => new Date(time).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const messageTime = time => new Date(time).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'});
const noteTitle = text => text.trim().split(/[\n。！？]/)[0].slice(0,40) || t('新笔记','New note');
const recentMessageCount = count => t(`最近 ${count} 条消息`,count===1?'Last message':`Last ${count} messages`);

function teamContext(record) {
  const parts=[];
  let remaining=4000, shortened=false;
  for(const raw of record.messages.filter(message=>message.text.trim()).slice(-6).reverse()){
    const message=presentMessage(raw,record);
    const prefix=`${message.author} · ${messageTime(message.time)}\n`;
    const characters=Array.from(message.text);
    const budget=remaining-Array.from(prefix).length-(parts.length?2:0);
    if(budget<2) break;
    const body=characters.length>budget?characters.slice(0,budget-1).join('')+'…':message.text;
    parts.unshift({id:message.id,text:prefix+body});
    remaining=budget-Math.min(characters.length,budget);
    if(characters.length>budget){shortened=true;break;}
  }
  if(!parts.length)return null;
  return {task:'action_items',conversationId:record.id,messageId:parts.at(-1).id,firstMessageId:parts[0].id,
    messageCount:parts.length,text:parts.map(part=>part.text).join('\n\n'),shortened};
}

export function openContent(kind, id, trigger, onChange, inlineHost=null, draft='', onAsk, onQuickAI) {
  if (!['conversation','note','assistant'].includes(kind)) return;
  if (inlineHost && !inlineHost.isConnected) return;
  const active=inlineHost?activeInline:activeModal;
  if (active) {
    let nextClose, cancelled=false;
    active.close(()=>{if(!cancelled)nextClose=openContent(kind,id,trigger,onChange,inlineHost,draft,onAsk,onQuickAI);});
    return next=>{if(nextClose)nextClose(next);else{cancelled=true;next?.();}};
  }
  const dialog=el('dialog','wc-panel'+(inlineHost?' wc-inline':matchMedia('(max-width:620px)').matches?' pm-dialog':''));
  const panel=el('div','wc-layout'),head=el('header','wc-head'),mark=el('div','wc-mark'),titles=el('div','wc-titles');
  const label=el('span','wc-kicker'),title=el('h2',''),members=el('p','wc-members'),headerActions=el('div','wc-header-actions');
  const body=el('div','wc-body'),content=el('div','wc-main'),foot=el('footer','wc-foot');
  const notice=el('p','wc-notice'), storage=el('p','wc-storage'), peek=el('div','wc-arrival');
  const announcement=el('span','wc-sr-only');announcement.setAttribute('role','status');
  peek.hidden=true;
  notice.setAttribute('role','status');storage.setAttribute('role','status');
  const closer=button('',()=>requestClose(),'wc-close','x');
  const backIcon=glyph('chevron-right',20);backIcon.classList.add('wc-chat-back-icon');closer.append(backIcon);
  closer.hidden=Boolean(inlineHost);
  titles.append(label,title,members);head.append(mark,titles,headerActions,closer);body.append(content,peek,announcement);
  panel.append(head,body,notice,storage,foot);dialog.append(panel);
  (inlineHost||document.body).append(dialog);
  let controller, beforeClose, afterClose, saveView, observer, closing=false, routeVersion=0;
  if(inlineHost)activeInline={dialog,close:requestClose};
  else activeModal={dialog,close:requestClose};

  function status(text='') {notice.textContent=text;storage.textContent=getStorageWarning();}
  function requestClose(next) {
    if(closing){if(next)afterClose=next;return;}
    const finish=()=>{
      saveView?.();afterClose=next;closing=true;controller?.abort();
      if(inlineHost) completeClose();else closePanel(dialog);
    };
    if(beforeClose) beforeClose(finish);else finish();
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  if(!inlineHost) dialog.addEventListener('click',event=>{if(event.target===dialog) requestClose();});
  dialog.addEventListener('close',completeClose,{once:true});
  function completeClose() {
    observer?.disconnect();controller?.abort();dialog.remove();
    if((inlineHost?activeInline:activeModal)?.dialog===dialog) {
      if(inlineHost)activeInline=null;else activeModal=null;
      if(afterClose) afterClose();
      else if(!inlineHost) {
        const replacement=trigger?.dataset.work && document.querySelector('[data-work="'+CSS.escape(trigger.dataset.work)+'"]');
        (trigger?.isConnected?trigger:replacement)?.focus({preventScroll:true});
      }
    }
  }
  function setHeader(section,heading,visual) {
    mark.replaceChildren(visual);headerActions.replaceChildren();label.textContent=section;title.textContent=heading;members.textContent='';
    dialog.setAttribute('aria-label',heading);
  }
  function go(nextKind,nextId,sourceMessage,returnFocus) {
    if(nextKind==='assistant' && sourceMessage && onAsk){
      if(inlineHost)onAsk(sourceMessage);
      else requestClose(()=>onAsk(sourceMessage));
      return;
    }
    saveView?.();saveView=null;
    kind=nextKind;id=nextId;routeVersion++;
    controller?.abort();controller=new AbortController();beforeClose=null;
    panel.dataset.kind=kind;
    closer.setAttribute('aria-label',kind==='conversation'?t('返回','Back'):t('关闭面板','Close panel'));
    content.replaceChildren();content.removeAttribute('tabindex');content.removeAttribute('aria-label');content.removeAttribute('role');
    foot.replaceChildren();peek.replaceChildren();peek.hidden=true;announcement.textContent='';content.scrollTop=0;status();
    const data=loadContent();storage.textContent=getStorageWarning();
    if(kind==='conversation') conversation(data.conversations.find(c=>c.id===id),sourceMessage,returnFocus);
    else if(kind==='note') note(data.notes.find(n=>n.id===id));
    else assistant(sourceMessage,draft);
  }
  function conversation(record,sourceMessage,returnFocus) {
    if(!record) {setHeader(t('对话','Chat'),t('找不到这段对话','Conversation unavailable'),glyph('users'));return;}
    const signal=controller.signal;
    const snapshotTitle=presentConversation(record);
    const group=Array.isArray(record.participants) ? record.participants.filter(person=>Number.isInteger(person)&&peopleNames[person]) : [];
    const visual=group.length ? el('div','wc-group-avatars') : avatar(record.person);
    if(group.length) visual.append(...group.map(avatar));
    setHeader('',snapshotTitle.title,visual);
    const membersCount=group.length+1;
    members.textContent=group.length?t(`${membersCount} 位成员`,`${membersCount} members`):'';
    const useDetailsMenu=Boolean(!inlineHost&&onQuickAI);
    const moveLabel = t('移动到工作组','Move to workgroup');
    let teamAction,teamDetails;
    const moveChat = button(useDetailsMenu?moveLabel:'',()=>{
      if(useDetailsMenu)teamDetails.parentElement.open=false;
      openWorkgroupDialog(useDetailsMenu?teamDetails:moveChat,{
        conversationId:record.id,onChange:(snapshot,{warning})=>{
          onChange?.(snapshot);
          if(!signal.aborted)status(warning||t('工作组已更新。','Workgroup updated.'));
        },
      });
    },useDetailsMenu?'wc-message-command':'wg-icon wg-chat-move','folder');
    moveChat.setAttribute('aria-label',moveLabel);
    moveChat.title=moveLabel;
    if(!useDetailsMenu)headerActions.append(moveChat);
    const simulatedHere=new Set();
    if(group.length||useDetailsMenu){
      const details=el('details','wc-chat-details'), menu=el('div','wc-chat-details-menu');
      teamDetails=el('summary','wc-chat-info');
      const detailsLabel=useDetailsMenu?t('会话选项','Chat options'):t('群聊详情','Group details');
      teamDetails.setAttribute('aria-label',detailsLabel);teamDetails.title=detailsLabel;
      if(useDetailsMenu)teamDetails.innerHTML=moreGlyph;
      else teamDetails.append(glyph('info',19));
      if(group.length){
        const memberList=el('p','wc-chat-members',[...group.map(person=>peopleNames[person]),t('自己','You')].join(t('、',', ')));
        teamAction=button(t('提取待办','Find action items'),()=>{
          const latestRecord=loadContent().conversations.find(item=>item.id===record.id);
          const context=latestRecord&&teamContext(latestRecord);
          if(context)go('assistant',null,context);
        },'wc-message-command','chip');
        teamAction.disabled=!record.messages.some(message=>message.text.trim());
        menu.append(memberList,teamAction);
      }
      if(useDetailsMenu){
        const quick=button(t('快捷问答','Open Sotto AI'),()=>{
          details.open=false;
          onQuickAI(teamDetails,requestClose);
        },'wc-message-command','chip');
        quick.dataset.work='quick-ai';
        quick.setAttribute('aria-haspopup','dialog');
        menu.append(quick,moveChat);
      }
      if(group.length&&snapshotTitle.sample){
        const simulate=button(t('模拟收到一条消息','Simulate receiving a message'),async()=>{
          const sampleId=uid();simulate.disabled=true;simulatedHere.add(sampleId);
          try {
            await receiveSampleMessage(record.id,sampleId,onChange);
            if(signal.aborted) return;
            details.open=false;teamDetails.focus({preventScroll:true});
            status(getStorageWarning()?t('已收到模拟消息。','Simulated message received.'):
              t('已收到模拟消息，可在另一标签页查看。','Simulated message received. You can view it in another tab.'));
          } catch {
            simulatedHere.delete(sampleId);
            if(!signal.aborted) status(t('模拟消息未能保存，请重试。','Couldn’t save the simulated message. Try again.'));
          } finally {simulate.disabled=false;}
        },'wc-message-command');
        menu.append(simulate);
      }
      details.append(teamDetails,menu);headerActions.append(details);
      document.addEventListener('click',event=>{if(!details.contains(event.target))details.open=false;},{signal});
      details.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&details.open){event.preventDefault();event.stopPropagation();details.open=false;teamDetails.focus();}
      });
    }
    const messages=el('div','wc-messages');
    const rows=new Map();
    const previous=conversationViews.get(record.id);
    let currentRecord=record,lastDay='',lastAuthor,lastTime,readFrame,dismissedMessage,ready=false;
    content.tabIndex=0;content.setAttribute('role','region');content.setAttribute('aria-label',t('对话记录','Conversation history'));
    content.append(messages);

    function addMessage(raw) {
      const message=presentMessage(raw,record), own=isOwnMessage(raw), person=authorPerson(raw,record);
      const date=new Date(message.time);
      const day=date.toDateString();
      const gap=date-lastTime;
      const continued=day===lastDay&&lastAuthor===raw.author&&gap>=0&&gap<5*60*1000&&!raw.simulated;
      if(day!==lastDay){
        lastDay=day;
        const options={month:'short',day:'numeric'};
        if(date.getFullYear()!==new Date().getFullYear())options.year='numeric';
        const weekday=day===new Date().toDateString()?t('今天','Today'):date.toLocaleDateString(locale,options);
        messages.append(el('div','wc-message-day',weekday));
      }
      lastAuthor=raw.author;lastTime=date;
      const row=el('article','wc-message'+(own?' wc-own':'')+(continued?' wc-message-continued':''));
      row.tabIndex=-1;row.dataset.messageId=message.id;
      const main=el('div','wc-message-main');
      const showAuthor=!own&&!continued&&group.length;
      const meta=el('div',showAuthor?'wc-message-meta':'wc-sr-only');
      meta.append(el('span','',message.author+(raw.simulated?t(' · 模拟消息',' · Simulated message'):'')));
      const time=el('time','wc-sr-only',messageTime(message.time));time.dateTime=message.time;
      meta.append(time);
      if(!own){
        if(!continued&&person!==null) row.append(avatar(person));
        else row.append(el('span','wc-avatar-spacer'));
      }
      const line=el('div','wc-message-line'), actions=el('div','wc-message-menu');
      actions.id=`wc-message-menu-${uid()}`;actions.setAttribute('popover','auto');
      const actionLabel=t('消息操作','Message actions');
      const more=button('',()=>{},'wc-message-more');
      more.innerHTML=moreGlyph;
      more.setAttribute('aria-label',actionLabel);more.title=actionLabel;
      more.setAttribute('popovertarget',actions.id);more.setAttribute('aria-expanded','false');
      more.dataset.messageAction='more';
      const saved=button(t('摘到笔记','Save to notes'),async()=>{
        actions.hidePopover();
        const version=routeVersion;saved.disabled=true;
        let noteId;
        try{
          await change(data=>{
            const existing=data.notes.find(n=>n.source?.conversationId===record.id && n.source?.messageId===message.id && !n.original);
            if(existing){noteId=existing.id;return;}
            noteId=uid();
            data.notes.unshift({id:noteId,title:noteTitle(message.text),body:message.text,updatedAt:stamp(),source:{conversationId:record.id,messageId:message.id}});
          },onChange);
          if(version===routeVersion && !closing){go('note',noteId);status(t('已摘到笔记','Saved to notes'));}
        }catch {if(version===routeVersion)status(t('保存摘录失败，请重试。','Couldn’t save the excerpt. Try again.'));}finally{saved.disabled=false;}
      },'wc-message-command','document');
      const polish=button(t('AI 润色','Polish with AI'),()=>{
        actions.hidePopover();
        go('assistant',null,{conversationId:record.id,messageId:message.id,author:message.author,text:message.text,time:message.time});
      },'wc-message-command','chip');
      actions.addEventListener('beforetoggle',event=>{
        if(event.newState==='closed'){more.setAttribute('aria-expanded','false');return;}
        const anchor=more.getBoundingClientRect(), view=dialog.getBoundingClientRect();
        const left=Math.max(view.left+8,Math.min(anchor.left,view.right-198));
        const above=anchor.bottom+116>window.innerHeight;
        actions.style.left=`${left}px`;
        actions.style.top=`${Math.max(3,above?anchor.top-111:anchor.bottom+4)}px`;
        more.setAttribute('aria-expanded','true');
      });
      const menuTime=el('time','wc-menu-time',displayTime(message.time));menuTime.dateTime=message.time;
      const bubble=el('p','wc-bubble',message.text);bubble.title=displayTime(message.time);
      actions.append(menuTime,polish,saved);line.append(bubble,more,actions);main.append(meta,line);
      row.append(main);messages.append(row);rows.set(message.id,row);
      return row;
    }

    const latest=()=>content.scrollHeight-content.clientHeight-content.scrollTop<=24;
    const toBottom=()=>{content.scrollTop=content.scrollHeight;};
    const attentive=()=>ready&&!closing&&dialog.open&&messages.isConnected&&document.visibilityState==='visible'&&document.hasFocus()&&
      (!inlineHost||!document.querySelector('dialog:modal'));
    const unreadIds=()=>getUnreadMessageIds(currentRecord);
    function locate(row, center=false) {
      const view=content.getBoundingClientRect(), target=row.getBoundingClientRect();
      const offset=center?Math.max(14,(view.height-target.height)/2):14;
      content.scrollTop+=target.top-view.top-offset;
    }
    const arrivalTitle=el('strong',''), arrivalSnippet=el('span','');
    const arrivalCopy=el('span','wc-arrival-copy');arrivalCopy.append(arrivalTitle,arrivalSnippet);
    const jump=button('',()=>{
      const row=rows.get(unreadIds()[0]);
      if(!row) return;
      simulatedHere.clear();locate(row);row.focus({preventScroll:true});scheduleRead();
    },'wc-arrival-jump');
    jump.append(glyph('chevron-down',16),arrivalCopy);
    const dismiss=button('',()=>{
      dismissedMessage=unreadIds().at(-1);showArrival();content.focus({preventScroll:true});
    },'wc-arrival-dismiss','x');
    dismiss.setAttribute('aria-label',t('收起新消息提示','Dismiss new message preview'));
    peek.append(jump,dismiss);

    function showArrival(unread=unreadIds()) {
      const last=unread.at(-1);
      const raw=currentRecord.messages.find(message=>message.id===last);
      if(!raw||last===dismissedMessage){peek.hidden=true;announcement.textContent='';return;}
      const message=presentMessage(raw,record);
      const count=t(`${unread.length} 条新消息`,unread.length===1?'1 new message':`${unread.length} new messages`);
      arrivalTitle.textContent=count;
      arrivalSnippet.textContent=`${message.author} · ${message.text}`;
      jump.setAttribute('aria-label',t(`${count}，跳到未读消息`,`${count}. Jump to unread messages`));
      peek.hidden=false;
      if(announcement.textContent!==count)announcement.textContent=count;
    }
    function scheduleRead() {
      if(readFrame!==undefined) return;
      readFrame=requestAnimationFrame(()=>{
        readFrame=undefined;
        if(signal.aborted) return;
        const unread=unreadIds();
        if(!attentive()||!unread.length){showArrival(unread);return;}
        const view=content.getBoundingClientRect();
        const top=Math.max(view.top,0),bottom=Math.min(view.bottom,window.innerHeight);
        const visible=unread.filter(id=>{
          if(simulatedHere.has(id))return false;
          const bubble=rows.get(id)?.querySelector('.wc-bubble');
          if(!bubble) return false;
          const box=bubble.getBoundingClientRect();
          return box.height>0&&Math.min(box.bottom,bottom)-Math.max(box.top,top)>=Math.min(box.height,24);
        });
        markMessagesRead(record.id,visible);
        showArrival(unread.filter(id=>!visible.includes(id)));
      });
    }
    function sync(snapshot, ownId) {
      const next=snapshot.conversations.find(item=>item.id===record.id);
      if(!next) return;
      const wasLatest=latest();
      const previousMessages=currentRecord.messages;
      const replace=previousMessages.some((message,index)=>{
        const entry=next.messages[index];
        return !entry||['id','author','authorId','text','time','simulated'].some(field=>message[field]!==entry[field]);
      });
      currentRecord=next;
      if(replace){messages.replaceChildren();rows.clear();lastDay='';lastAuthor=undefined;lastTime=undefined;}
      const additions=next.messages.slice(replace?0:previousMessages.length);
      if(additions.length) messages.querySelector('.wc-empty')?.remove();
      if(teamAction)teamAction.disabled=!next.messages.some(message=>message.text.trim());
      for(const message of additions) addMessage(message);
      if(replace&&!next.messages.length) showEmpty();
      if(ownId||(additions.length&&wasLatest&&attentive()))toBottom();
      scheduleRead();
    }

    function showEmpty(){messages.append(el('p','wc-empty',t('还没有消息。','No messages yet.')));}
    record.messages.forEach(addMessage);
    if(!record.messages.length) showEmpty();
    const form=el('form','wc-compose'),input=el('textarea','wc-compose-input'),send=el('button','wc-primary',t('发送','Send'));
    input.rows=1;input.placeholder=t('写一条消息…','Write a message…');input.setAttribute('aria-label',t('消息内容','Message'));
    input.value=readDraft(record.id);
    send.type='submit';updateSend();
    form.append(input,send);foot.append(form);

    function updateSend(){send.disabled=conversationSends.has(record.id)||!input.value.trim();}
    const pendingSend=conversationSends.get(record.id);
    pendingSend?.promise.then(snapshot=>{
      if(signal.aborted)return;
      if(snapshot){
        if(!pendingSend.draftEdited)input.value=readDraft(record.id);
        sync(snapshot);
      }
      updateSend();
    });

    saveView=()=>conversationViews.set(record.id,{
      text:input.value,start:input.selectionStart,end:input.selectionEnd,
      top:content.scrollTop,atLatest:latest(),
    });
    if(previous) input.setSelectionRange(previous.start,previous.end);
    requestAnimationFrame(()=>{
      if(signal.aborted||!messages.isConnected) return;
      const source=rows.get(sourceMessage);
      if(source&&returnFocus!=='team-actions') source.classList.add('wc-source-hit');
      if(previous && returnFocus){
        if(previous.atLatest) toBottom();else content.scrollTop=previous.top;
        const target=returnFocus==='team-actions'?teamDetails:source?.querySelector('[data-message-action="'+returnFocus+'"]')||source;
        target?.focus({preventScroll:true});
      }else if(source){
        locate(source,true);source.focus({preventScroll:true});
      }else{
        const firstUnread=rows.get(unreadIds()[0]);
        if(firstUnread)locate(firstUnread);
        else if(previous&&!previous.atLatest)content.scrollTop=previous.top;
        else toBottom();
      }
      ready=true;scheduleRead();
      // The phone panel enters from below the viewport without changing its size.
      for(const animation of dialog.getAnimations())animation.finished.then(scheduleRead,()=>{});
    });
    content.addEventListener('scroll',()=>{
      messages.querySelector('.wc-message-menu:popover-open')?.hidePopover();
      scheduleRead();
    },{signal,passive:true});
    window.addEventListener('storage',event=>{if(event.key===contentKey||event.key===null)sync(loadContent());},{signal});
    window.addEventListener(unreadChangeEvent,()=>sync(loadContent()),{signal});
    window.addEventListener('focus',scheduleRead,{signal});
    window.addEventListener('scroll',scheduleRead,{signal,passive:true});
    document.addEventListener('visibilitychange',scheduleRead,{signal});
    document.addEventListener('close',scheduleRead,{signal,capture:true});
    const resize=new ResizeObserver(scheduleRead);
    resize.observe(content);
    signal.addEventListener('abort',()=>resize.disconnect(),{once:true});

    input.addEventListener('input',()=>{
      const operation=conversationSends.get(record.id);
      if(operation)operation.draftEdited=true;
      writeDraft(record.id,input.value);updateSend();
    });
    input.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();form.requestSubmit();}});
    form.addEventListener('submit',e=>{
      e.preventDefault();
      const text=input.value;if(!text.trim()||send.disabled)return;
      const operation={draftEdited:false};
      conversationSends.set(record.id,operation);updateSend();
      operation.promise=sendMessage(text,operation);
    });
    async function sendMessage(text,operation) {
      const version=routeVersion,msg={id:uid(),author:'自己',authorId:null,text,time:stamp()};
      try{
        const snapshot=await change(data=>{const target=data.conversations.find(c=>c.id===record.id);if(!target)throw Error();target.messages.push(msg);},onChange);
        if(!operation.draftEdited){
          const stored=conversationViews.get(record.id);
          if(stored?.text===text) Object.assign(stored,{text:'',start:0,end:0});
          writeDraft(record.id,'');
        }
        if(version!==routeVersion||closing)return snapshot;
        sync(snapshot,msg.id);
        const row=rows.get(msg.id);
        if(row) animateElement(row,[{opacity:0,transform:'translateY(4px)'},{opacity:1,transform:'none'}]);
        if(!operation.draftEdited)input.value='';
        if([input,send,document.body].includes(document.activeElement))input.focus({preventScroll:true});
        status();
        return snapshot;
      }catch {if(version===routeVersion)status(t('消息未能保存，请重试。','Couldn’t save your message. Try again.'));}
      finally{conversationSends.delete(record.id);updateSend();}
    }
  }
  function note(record) {
    if(id&&!record){setHeader(t('笔记','Notes'),t('找不到这条笔记','Note unavailable'),glyph('document'));return;}
    let saved=record || {id:uid(),title:'',body:'',updatedAt:''}, writing=false;
    let displayed=presentNote(saved);
    const editLabel=t('编辑笔记','Edit note');
    setHeader(t('笔记','Notes'),record?editLabel:t('新建笔记','New note'),glyph('document',23));
    const name=el('input','wc-input'),body=el('textarea','wc-input wc-note-body');
    name.value=displayed.title;name.placeholder=t('笔记标题','Note title');
    body.value=displayed.body;body.placeholder=t('记下想保留的内容…','Write a note…');
    const editor=el('div','wc-editor');editor.append(field(t('标题','Title'),name),field(t('内容','Note'),body));content.append(editor);
    const actions=el('div','wc-actions');
    const save=button(t('保存笔记','Save note'),()=>persist(),'wc-primary','check');
    const meta=el('small','wc-muted',saved.updatedAt?displayTime(saved.updatedAt):t('仅此浏览器可见','Stored in this browser'));
    actions.append(meta,save);foot.append(actions);
    const dirty=()=>name.value!==displayed.title||body.value!==displayed.body;
    const refresh=()=>{save.disabled=writing||!dirty()||!(name.value.trim()||body.value.trim());};
    const changed=()=>{refresh();status();};
    name.addEventListener('input',changed);body.addEventListener('input',changed);refresh();
    async function persist(next) {
      if(writing) return;
      if(!dirty()){next?.();return;}
      if(!name.value.trim()&&!body.value.trim()){status(t('请写下标题或内容。','Enter a title or write a note.'));return;}
      const nextNote={...saved,title:name.value===displayed.title&&saved.title?saved.title:name.value.trim()||noteTitle(body.value),
        body:body.value===displayed.body?saved.body:body.value,updatedAt:stamp()};
      let conflict=false;
      writing=true;save.disabled=true;name.readOnly=true;body.readOnly=true;
      try{
        await change(data=>{
          const i=data.notes.findIndex(n=>n.id===nextNote.id);
          if(i>=0 && data.notes[i].updatedAt!==saved.updatedAt){
            nextNote.id=uid();nextNote.title=presentNote({...nextNote,id:saved.id}).title+t('（副本）',' (copy)');
            nextNote.body=presentNote({...nextNote,id:saved.id}).body;
            conflict=true;data.notes.unshift(nextNote);
          }else if(i>=0) data.notes[i]=nextNote;else data.notes.unshift(nextNote);
        },onChange);
        saved=nextNote;displayed=presentNote(saved);id=saved.id;
        name.value=displayed.title;body.value=displayed.body;meta.textContent=displayTime(saved.updatedAt);
        title.textContent=editLabel;dialog.setAttribute('aria-label',editLabel);
        status(conflict?t('另一页面已更新旧版本，当前编辑已存为副本。','This note changed in another tab. Your edits were saved as a copy.'):t('笔记已保存','Note saved'));next?.();
      }catch {status(t('保存笔记失败，请重试。','Couldn’t save the note. Try again.'));}
      finally {writing=false;name.readOnly=false;body.readOnly=false;refresh();}
    }
    function leave(next) {
      if(!dirty()){next();return;}
      if(content.querySelector('.wc-confirm')) return;
      const confirm=el('div','wc-confirm');
      confirm.append(el('p','',t('要保留刚才的修改吗？','Save your changes?')),
        button(t('保存并继续','Save and continue'),()=>persist(()=>{confirm.remove();next();}),'wc-primary'),
        button(t('放弃修改','Discard'),()=>{confirm.remove();next();},'wc-button'),
        button(t('继续编辑','Keep editing'),()=>{confirm.remove();body.focus();},'wc-text-button'));
      content.append(confirm);confirm.scrollIntoView({block:'nearest'});confirm.querySelector('button').focus({preventScroll:true});
    }
    beforeClose=leave;
    if(saved.source){
      const source=saved.source;
      const linkLabel=source.messageCount?t('查看群聊来源','View source in chat'):t('查看原消息','View original message');
      const back=button(linkLabel,()=>leave(()=>go('conversation',source.conversationId,source.messageId,
        conversationViews.has(source.conversationId)?'more':undefined)),'wc-source','link');
      editor.prepend(back);
    }
    if(saved.original && saved.model){
      const original=el('details','wc-original');original.append(el('summary','',t('查看整理前原文','View text before editing')),el('p','',saved.original));
      editor.append(original);
    }
  }
  function assistant(context, draft) {
    const teamTask=context?.task==='action_items';
    const runLabel=teamTask?t('提取待办','Find action items'):context?t('润色消息','Polish message'):t('开始整理','Edit draft');
    const cloudSource=provider=>teamTask
      ?t(`使用 ${provider} 在云端处理所选消息、发送人和时间。`,`${provider} processes the selected messages, senders, and timestamps in the cloud.`)
      :context?t(`使用 ${provider} 在云端处理所选消息。`,`${provider} processes the selected message in the cloud.`):
        t(`使用 ${provider} 在云端处理当前草稿。`,`${provider} processes this draft in the cloud.`);
    const brand=el('img','wc-brand-mark');
    brand.src=new URL('./brand.svg',import.meta.url).href;
    brand.alt='';
    setHeader(t('文字模型','Writing model'),teamTask?runLabel:context?t('AI 润色消息','Polish message'):t('AI 整理','AI writing assistant'),brand);
    const signal=controller.signal;
    const editor=el('div','wc-editor'),source=el('textarea','wc-input wc-ai-source'),models=el('select','wc-input');
    source.rows=context&&!teamTask?3:5;
    if(context){
      source.value=context.text;source.readOnly=true;
      const sourceCaption=teamTask?recentMessageCount(context.messageCount):`${context.author} · ${displayTime(context.time)}`;
      editor.append(el('p','wc-muted',sourceCaption+(context.shortened?t(' · 部分文字已截短',' · Some text was shortened'):'')));
    }else{
      source.value=draft;source.maxLength=4000;source.placeholder=t('输入要整理的文字…','Enter text to edit…');
    }
    const hint=el('p','wc-muted',t('正在读取文字模型…','Checking writing models…'));
    hint.setAttribute('role','status');
    const cloudNotice=el('p','wc-muted');
    cloudNotice.id='wc-cloud-source-'+uid();cloudNotice.hidden=true;
    const pair=el('a','wc-pair',t('配对 Mac','Pair with a Mac'));
    const pairPage=new URL('../',import.meta.url);
    pairPage.searchParams.set('lang',language);pairPage.hash='me';
    pair.href=pairPage.href;pair.hidden=true;
    const result=el('section','wc-result');result.hidden=true;
    const output=el('textarea','wc-input');output.rows=5;
    const resultTitle=teamTask?t('待办草稿','Action items draft'):t('整理结果','Edited draft');
    output.setAttribute('aria-label',resultTitle);
    const resultLabel=el('h3','',resultTitle);result.append(resultLabel,output);
    editor.append(field(teamTask?t('群聊消息','Messages from chat'):t('原文','Original text'),source),field(t('整理模型','Editing model'),models),cloudNotice,hint,pair,result);content.append(editor);
    const run=button(runLabel,refine,'wc-primary','chip');
    const save=button(t('保存原文为笔记','Save original as note'),()=>saveDraft(false),'wc-button','document');
    const saveResult=button(t('保存为笔记','Save as note'),()=>saveDraft(true),'wc-primary','check');
    const copy=button(t('复制','Copy'),copyResult,'wc-button','copy');
    const back=context ? button(t('返回对话','Back to chat'),()=>go('conversation',context.conversationId,context.messageId,teamTask?'team-actions':'more'),'wc-button') : save;
    back.classList.add('wc-ai-back');
    const actions=el('div','wc-ai-actions');actions.append(back,run,copy,saveResult);foot.append(actions);
    let pending=false, saving=false, modelState, chosenModel='', original='', savedOutput='';

    function controls() {
      const provider=remoteModelProvider(models.value);
      save.disabled=saving||!source.value.trim();
      run.disabled=pending||!models.value||!source.value.trim()||Array.from(source.value).length>4000;
      models.disabled=pending||!models.options.length;
      saveResult.disabled=saving||!output.value.trim()||output.value===savedOutput;
      copy.disabled=!output.value.trim();
      label.textContent=provider||(
        models.value?t('本机模型','Local model'):t('文字模型','Writing model'));
      cloudNotice.hidden=!provider;
      if(provider)cloudNotice.textContent=cloudSource(provider);
      for(const control of [models,run]){
        if(provider)control.setAttribute('aria-describedby',cloudNotice.id);
        else control.removeAttribute('aria-describedby');
      }
      run.replaceChildren(glyph('chip',16),document.createTextNode(pending?t('正在整理…','Editing…'):runLabel));
      run.hidden=!result.hidden;
      copy.hidden=saveResult.hidden=result.hidden;
    }
    function invalidate() {
      chosenModel='';result.hidden=true;savedOutput='';status();controls();
    }
    source.addEventListener('input',invalidate);models.addEventListener('change',invalidate);output.addEventListener('input',controls);
    controls();
    async function available() {
      try{
        const response=await modelFetch('/api/analysis/models',{signal});
        if(signal.aborted)return;
        if(response.status===403){
          models.replaceChildren();
          hint.textContent=t('配对 Mac 后可使用文字模型。','Pair with a Mac to use writing models.');
          pair.hidden=false;
          modelState=await modelFetch('/api/status',{signal}).then(response=>response.ok?response.json():null).catch(()=>null);
          return;
        }
        if(!response.ok) throw Error();
        const data=await response.json();
        if(signal.aborted)return;
        rememberModelProviders(data);
        const installed=data.models?.filter(model=>typeof model==='string')??[];
        if(installed.length){
          showTextModels(models,installed,installed.includes(models.value)?models.value:undefined);
          hint.textContent=Array.from(source.value).length>4000
            ?t('每次最多整理 4,000 个字符。','You can edit up to 4,000 characters at a time.')
            :t('整理结果可以继续编辑。','You can edit the resulting draft.');
        }else{
          models.replaceChildren();
          hint.textContent=t('当前没有可用的文字整理模型。','There’s no writing model available.');
        }
        pair.hidden=true;
      }catch {if(!signal.aborted)hint.textContent=t('无法连接模型服务。','Couldn’t reach the model service.');}finally{controls();}
    }
    available();
    pair.addEventListener('click',event=>{
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      if(editor.querySelector('.wc-pairing'))return;
      const box=el('section','wc-pairing');pair.after(box);
      const start=setupPairing({
        getStatus:()=>modelState,refresh:available,notify:status,closeSheet:()=>box.remove(),
        openSheet:(_title,markup)=>{
          // Markup comes from the shared pairing form. Its server feedback is
          // assigned by that form using textContent.
          box.innerHTML=markup;
          const cancel=button(t('取消配对','Cancel pairing'),()=>box.remove(),'wc-text-button');box.append(cancel);
          box.querySelector('input')?.focus({preventScroll:true});
        },
      });
      start();
    });
    async function refine() {
      if(run.disabled) return;
      const text=source.value,model=models.value;
      const modelLabel=textModelLabel(model);
      pending=true;controls();status(t('正在使用 '+modelLabel+' 整理…','Editing with '+modelLabel+'…'));
      try{
        const payload=teamTask?{text,model,task:'action_items',language}:{text,model};
        if(remoteModelProvider(model))payload.cloudConsent=true;
        const response=await modelFetch('/api/refine',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
        if(signal.aborted)return;
        const data=await response.json().catch(()=>null);
        if(!response.ok&&Object.hasOwn(remoteModelErrors,data?.error)){status(remoteModelErrors[data.error]);return;}
        if(response.status===403){status(t('请重新配对 Mac 后重试。','Pair with your Mac again and retry.'));await available();return;}
        if(response.status===429){status(t('模型正在整理另一段文字，请稍后重试。','The model is editing another draft. Try again in a moment.'));return;}
        if(!response.ok||typeof data?.text!=='string'||!data.text.trim()) throw Error();
        if(signal.aborted)return;
        if(source.value!==text){status(t('原文已修改，请重新整理。','The original text changed. Run the edit again.'));return;}
        original=text;chosenModel=data.model||model;output.value=data.text;
        const chosenLabel=textModelLabel(chosenModel);
        result.hidden=false;status(t('已由 '+chosenLabel+' 整理。','Edited with '+chosenLabel+'.'));
        result.scrollIntoView({block:'nearest'});animateElement(result,[{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}]);
        output.focus({preventScroll:true});
      }catch{if(!signal.aborted)status(t('模型未能完成整理，请重试。','The model couldn’t edit the draft. Try again.'));}
      finally{pending=false;controls();}
    }
    async function copyResult() {
      try{
        await navigator.clipboard.writeText(output.value);
      }catch{
        if(signal.aborted)return;
        output.focus({preventScroll:true});output.select();
        let copied=false;
        try {copied=document.execCommand?.('copy');} catch {}
        if(!copied){
          status(t('已选中整理稿，可手动复制。','The draft is selected. You can copy it manually.'));
          return;
        }
      }
      if(!signal.aborted)status(t('已复制整理稿','Draft copied'));
    }
    async function saveDraft(refined) {
      const text=refined?output.value:source.value;if(saving||!text.trim())return;
      saving=true;controls();
      const note={id:uid(),title:noteTitle(text),body:text,updatedAt:stamp()};
      if(refined){note.model=chosenModel;note.original=original;}
      if(context)note.source={conversationId:context.conversationId,messageId:context.messageId};
      if(teamTask)Object.assign(note.source,{firstMessageId:context.firstMessageId,messageCount:context.messageCount});
      try{
        await change(data=>data.notes.unshift(note),onChange);
        if(signal.aborted)return;
        savedOutput=text;
        if(!context)go('note',note.id);
        status(t('已保存为笔记','Saved as a note'));
      }catch{if(!signal.aborted)status(t('保存笔记失败，请重试。','Couldn’t save the note. Try again.'));}
      finally{saving=false;controls();}
    }
  }
  go(kind,id);
  if(inlineHost){
    // A non-modal dialog with its open attribute keeps focus on the thread list.
    dialog.open=true;
    observer=new MutationObserver(()=>{if(!dialog.isConnected)completeClose();});
    observer.observe(document.body,{childList:true,subtree:true});
  }else{
    dialog.showModal();openPanel(dialog,trigger);
  }
  return requestClose;
}
