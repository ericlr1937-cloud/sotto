import { locale, peopleNames, t } from './locale.js';

export const contentKey = 'nearvoice.workspace.content.v1';
export const unreadChangeEvent = 'sotto:chat-unread-change';
export const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
export const workgroupNameMaxLength = 40;
const readBaselineKey = 'nearvoice.workspace.chat.read-baseline.v1';
const readPrefix = 'nearvoice.workspace.chat.read.v1:';
const seedPeople = ['林悦', '陈默', '苏禾'];
const self = '自己';
const sampleReply = ['我刚更新了体验清单，方便时看一下。','I just updated the walkthrough checklist. Have a look when you can.'];
const seedWorkgroup = {id:'prototype-project',name:['原型项目','Prototype project']};
const reservedWorkgroupNames = ['全部','All','未分组','Unassigned'];
const compareWorkgroupNames = new Intl.Collator(locale,{sensitivity:'accent'}).compare;
const seedConversations = [
  {id:'prototype', person:0, title:['原型体验安排','Prototype walkthrough'], messages:[
    ['p1',0,'这次体验先走一遍两个人在公共场所通话的流程。','Let’s start with two people trying a call in a public space.',0,9,28],
    ['p2',null,'好，我准备两副蓝牙耳机，先用手机麦克风。','I’ll bring two pairs of Bluetooth headphones. We can start with the phone microphone.',0,9,32],
    ['p3',0,'记得把进入房间、静音和退出这三个动作都过一遍。','Let’s test joining the room, muting and leaving.',0,9,41],
  ]},
  {id:'connection', person:1, title:['耳机连接与收音','Headphones and audio input'], messages:[
    ['c1',1,'耳机连好后，先检查声音是不是从耳机里出来。','After pairing the headphones, check that the audio plays through them.',1,16,20],
    ['c2',null,'我会把收音设备和收听设备分开标出来。','I’ll label the microphone and audio output separately.',1,16,24],
    ['c3',1,'可以，面罩的实体键等有硬件后再联测。','Sounds good. We can test the mask’s physical buttons when the hardware is ready.',1,16,36],
  ]},
  {id:'observations', person:2, title:['整理访谈笔记','Interview notes'], messages:[
    ['s1',2,'访谈时想留一份原话，整理稿可以另外存。','I’d like to keep the original interview quotes and save the edited notes separately.',2,14,15],
    ['s2',null,'我先把关键的几句摘出来。','I’ll pull out a few key quotes first.',2,14,18],
  ]},
  {id:'pilot-team', person:0, participants:[0,1,2], title:['原型体验小组','Prototype Pilot'], messages:[
    ['g1',0,'大家有空的话，周五下午一起过一遍原型。','Is everyone free to walk through the prototype on Friday afternoon?',0,10,2],
    ['g2',1,'我可以。先用手机麦克风和蓝牙耳机把流程跑通？','I am. Shall we start with a phone mic and Bluetooth headphones?',0,10,4],
    ['g3',null,'可以，我来开房间。','Yes, I’ll open the room.',0,10,6],
    ['g4',2,'我来记录加入、静音、退出时每个人看到的状态。','I’ll note what each person sees when joining, muting and leaving.',0,10,8],
    ['g5',0,'也试一下退出后重新加入，看看能不能接上。','Let’s also leave and rejoin to see if the call reconnects.',0,10,11],
    ['g6',1,'收到。我会分别确认收音输入和耳机输出。','Got it. I’ll check the microphone input and headphone output separately.',0,10,12],
    ['g7',2,'访谈里的原话我会单独留一份，整理稿放到笔记里。','I’ll keep the interview quotes and put the edited version in Notes.',0,10,15],
    ['g8',null,'我把体验清单补上重连和退出两个动作。','I’ll add reconnecting and leaving to the test checklist.',0,10,17],
    ['g9',0,'好，周五 15:00 见。','Great. See you Friday at 3 p.m.',0,10,21],
  ]},
];
const seedNotes = [
  {id:'test-notes',title:['双人语音体验清单','Two-person call checklist'],
    body:['进入同一个房间，确认双方都能听见。\n切换静音，观察对方看到的麦克风状态。\n退出房间，再试一次加入。','Join the same room and check that you can hear each other.\nMute your microphone and check what the other person sees.\nLeave the room, then try joining again.'],
    date:[0,10,5],source:{conversationId:'prototype',messageId:'p3'}},
  {id:'sound-route',title:['收音与收听','Microphone and headphones'],
    body:['面罩负责采集语音，外接蓝牙耳机负责收听。样机就绪前，使用手机或电脑麦克风验证流程。','The mask captures speech and a separate Bluetooth headset plays audio. Use a phone or computer microphone to test the flow until the prototype is available.'],date:[1,17,10]},
];

const clone = data => JSON.parse(JSON.stringify(data));
const validPerson = index => Number.isInteger(index) && index >= 0 && index < seedPeople.length;
let memory, storageWarning = '';
let readBaseline, lastUnreadSummary = '', unreadUpdatePending = false;
const receipts = new Set();

function at(reference, days, hours, minutes) {
  const date = new Date(reference);
  date.setDate(date.getDate() - days);
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

function initialConversation(seed, reference) {
  const {messages, title, ...record} = seed;
  if (record.participants) record.sample = true;
  return {...record, title:title[0], messages:messages.map(([id, authorId, text, , ...date])=>({
    id, authorId, author:seedPeople[authorId] ?? self, text, time:at(reference,...date),
  }))};
}

function initialContent() {
  const reference = Date.now();
  return {
    workgroups:[{id:seedWorkgroup.id,name:seedWorkgroup.name[0]}],
    conversations:seedConversations.map(seed=>{
      const record = initialConversation(seed,reference);
      if (record.id==='pilot-team') record.workgroupId = seedWorkgroup.id;
      return record;
    }),
    notes:seedNotes.map(({date,title,body,...note})=>({...note,title:title[0],body:body[0],updatedAt:at(reference,...date)})),
  };
}

function withSampleGroup(data) {
  const seed = seedConversations.at(-1);
  if (data.conversations.some(record=>record.id===seed.id)) return data;
  const existingTime = data.conversations.find(record=>record.id==='prototype')?.messages.find(message=>message.id==='p1')?.time;
  const reference = Date.parse(existingTime);
  data.conversations.push(initialConversation(seed,Number.isFinite(reference)?reference:Date.now()));
  return data;
}

function withWorkgroups(data) {
  data.workgroups = Array.isArray(data.workgroups) ? data.workgroups.filter(group=>group &&
    typeof group.id==='string' && group.id.trim() && typeof group.name==='string' && group.name.trim()) : [];
  const ids = new Set(data.workgroups.map(group=>group.id));
  for (const record of data.conversations) {
    if (!ids.has(record.workgroupId)) delete record.workgroupId;
  }
  return data;
}

function localSeed(value, pair) {
  return pair && value===pair[0] ? t(...pair) : value;
}

function hasDefaultWorkgroupName(group) {
  return group.id===seedWorkgroup.id && group.name===seedWorkgroup.name[0];
}

function displayedWorkgroupName(group) {
  return hasDefaultWorkgroupName(group) ? t(...seedWorkgroup.name) : group.name;
}

function workgroupNames(group) {
  return hasDefaultWorkgroupName(group) ? seedWorkgroup.name : [group.name];
}

export function authorPerson(message, record) {
  if (validPerson(message.authorId)) return message.authorId;
  const seed = seedConversations.find(item=>item.id===record.id)?.messages.find(item=>item[0]===message.id);
  return seed && seedPeople[seed[1]]===message.author ? seed[1] : null;
}

export function isOwnMessage(message) {
  return message.author === self;
}

function isIncomingMessage(message, conversationId) {
  return !isOwnMessage(message) && !seedConversations.some(seed=>
    seed.id===conversationId && seed.messages.some(([id])=>id===message.id));
}

const receiptKey = (conversationId,messageId) => readPrefix+JSON.stringify([conversationId,messageId]);

function initializeReadBaseline(data) {
  if (readBaseline) return;
  try {
    const existing = localStorage.getItem(readBaselineKey);
    if (existing!==null) {
      readBaseline = new Set(JSON.parse(existing));
      return;
    }
  } catch {}
  // Treat records that predate unread tracking as history. Live arrivals are appended after this snapshot.
  readBaseline = new Set(data.conversations.flatMap(record=>record.messages
    .filter(message=>isIncomingMessage(message,record.id)).map(message=>receiptKey(record.id,message.id))));
  try { localStorage.setItem(readBaselineKey,JSON.stringify([...readBaseline])); } catch {}
}

export function getUnreadMessageIds(record) {
  if (!readBaseline) loadContent();
  return record.messages.filter(message=>{
    if (!isIncomingMessage(message,record.id)) return false;
    const key = receiptKey(record.id,message.id);
    if (readBaseline.has(key) || receipts.has(key)) return false;
    try { return localStorage.getItem(key)!=='1'; }
    catch { return true; }
  }).map(message=>message.id);
}

export function getUnreadSummary(data=loadContent()) {
  const counts = data.conversations.map(record=>[record.id,getUnreadMessageIds(record).length])
    .filter(([,count])=>count>0);
  return {totalUnread:counts.reduce((sum,[,count])=>sum+count,0),unreadConversations:counts.length,
    byConversation:Object.fromEntries(counts)};
}

export function markMessagesRead(conversationId, messageIds) {
  if (!messageIds.length) return;
  for (const id of messageIds) {
    const key = receiptKey(conversationId,id);
    receipts.add(key);
    // Independent keys let two tabs acknowledge different messages without overwriting each other.
    try { localStorage.setItem(key,'1'); } catch {}
  }
  publishUnreadSummary();
}

function publishUnreadSummary() {
  if (unreadUpdatePending) return;
  unreadUpdatePending = true;
  queueMicrotask(()=>{
    unreadUpdatePending = false;
    const detail = getUnreadSummary();
    const signature = JSON.stringify(detail.byConversation);
    if (signature===lastUnreadSummary) return;
    lastUnreadSummary = signature;
    window.dispatchEvent(new CustomEvent(unreadChangeEvent,{detail}));
  });
}

export function presentMessage(message, record) {
  const seed = seedConversations.find(item=>item.id===record.id)?.messages.find(item=>item[0]===message.id);
  const person = authorPerson(message, record);
  return {...message,
    sample:Boolean(seed || message.simulated || message.sample),
    sentByMe:isOwnMessage(message),
    author:isOwnMessage(message)?t('自己','You'):seedPeople[person]===message.author?peopleNames[person]:message.author,
    text:localSeed(message.text, message.simulated?sampleReply:seed?.slice(2,4)),
  };
}

export function presentNote(note) {
  const seed = seedNotes.find(item=>item.id===note.id);
  return {...note,sample:Boolean(note.sample || (seed && seed.title.includes(note.title) && seed.body.includes(note.body))),
    title:localSeed(note.title,seed?.title),body:localSeed(note.body,seed?.body)};
}

export function presentConversation(record) {
  const seed = seedConversations.find(item=>item.id===record.id);
  return {...record,sample:record.sample??Boolean(seed),title:localSeed(record.title,seed?.title),messages:record.messages.map(message=>presentMessage(message,record))};
}

export function presentContent(data) {
  return {...data,
    workgroups:(data.workgroups??[]).map(group=>({...group,name:displayedWorkgroupName(group)})),
    conversations:data.conversations.map(presentConversation),notes:data.notes.map(presentNote),
  };
}

export function getStorageWarning() {return storageWarning;}

function remember(data) {
  memory = data;
  initializeReadBaseline(data);
  if (!storageWarning) {
    try { localStorage.setItem(contentKey, JSON.stringify(data)); }
    catch { storageWarning = t('浏览器无法保存更改，当前内容仅保留在这个页面。','Your browser couldn’t save changes. They will stay on this page for now.'); }
  }
  return clone(memory);
}

export function loadContent() {
  if (storageWarning) return clone(memory);
  try {
    const raw = localStorage.getItem(contentKey);
    if (raw === null) return remember(initialContent());
    const data = JSON.parse(raw);
    if (!(Array.isArray(data.conversations) && Array.isArray(data.notes) &&
      data.conversations.every(c=>c && typeof c.id==='string' && typeof c.title==='string' && validPerson(c.person) &&
        Array.isArray(c.messages) && c.messages.every(m=>m && [m.id,m.author,m.text,m.time].every(v=>typeof v==='string'))) &&
      data.notes.every(n=>n && [n.id,n.title,n.body,n.updatedAt].every(v=>typeof v==='string')))) throw Error();
    memory = withWorkgroups(withSampleGroup(data));
    initializeReadBaseline(memory);
    return clone(memory);
  } catch {
    storageWarning = t('浏览器存储暂不可读，当前更改仅保留在这个页面。','Browser storage is unavailable. Changes will stay on this page for now.');
    memory ||= initialContent();
    initializeReadBaseline(memory);
    return clone(memory);
  }
}

export async function change(update, onChange) {
  const write = () => {
    const data = loadContent();
    update(data);
    return remember(data);
  };
  const snapshot = navigator.locks ? await navigator.locks.request(contentKey, write) : write();
  publishUnreadSummary();
  onChange?.(snapshot);
  return snapshot;
}

function workgroupName(data, name, currentId) {
  const trimmed = typeof name==='string' ? name.trim() : '';
  if (!trimmed) throw new TypeError(t('请输入工作组名称。','Enter a workgroup name.'));
  if (trimmed.length>workgroupNameMaxLength) throw new RangeError(t(`工作组名称最多 ${workgroupNameMaxLength} 个字符。`,
    `Workgroup names can contain up to ${workgroupNameMaxLength} characters.`));
  const names = workgroupNames({id:currentId,name:trimmed});
  const matches = existing=>names.some(candidate=>compareWorkgroupNames(existing,candidate)===0);
  if (reservedWorkgroupNames.some(matches)) throw new RangeError(t('这个名称用于聊天筛选，请换一个。',
    'This name is used by a chat filter. Choose a different name.'));
  const duplicate = data.workgroups.some(group=>group.id!==currentId && workgroupNames(group).some(matches));
  if (duplicate) throw new RangeError(t('已有同名工作组。','A workgroup with this name already exists.'));
  return trimmed;
}

function findWorkgroup(data, id) {
  const group = data.workgroups.find(item=>item.id===id);
  if (!group) throw new RangeError(t('该工作组已不存在。','This workgroup no longer exists.'));
  return group;
}

export function createWorkgroup(name, onChange) {
  return change(data=>{
    data.workgroups.push({id:uid(),name:workgroupName(data,name)});
  },onChange);
}

export function renameWorkgroup(id, name, onChange) {
  return change(data=>{
    const group = findWorkgroup(data,id);
    const nextName = workgroupName(data,name,id);
    if (nextName!==displayedWorkgroupName(group)) group.name = nextName;
  },onChange);
}

export function moveConversationToWorkgroup(conversationId, workgroupId, onChange) {
  return change(data=>{
    const record = data.conversations.find(item=>item.id===conversationId);
    if (!record) throw new RangeError(t('这条聊天已不存在。','This conversation no longer exists.'));
    if (workgroupId===null) {
      delete record.workgroupId;
      return;
    }
    record.workgroupId = findWorkgroup(data,workgroupId).id;
  },onChange);
}

export function removeWorkgroup(id, onChange) {
  return change(data=>{
    findWorkgroup(data,id);
    data.workgroups = data.workgroups.filter(group=>group.id!==id);
    for (const record of data.conversations) {
      if (record.workgroupId===id) delete record.workgroupId;
    }
  },onChange);
}

export function receiveMessage(conversationId, message, onChange) {
  if (!message || ![message.id,message.author,message.text,message.time].every(value=>typeof value==='string'&&value.trim()) ||
      !Number.isFinite(Date.parse(message.time)) || !isIncomingMessage(message,conversationId)) {
    throw new TypeError('A new incoming message needs an id, sender, text and valid time.');
  }
  return change(data=>{
    const record = data.conversations.find(item=>item.id===conversationId);
    if (!record) throw new RangeError('Conversation unavailable.');
    if (!record.messages.some(item=>item.id===message.id)) record.messages.push({...message});
  },onChange);
}

export function receiveSampleMessage(conversationId, id, onChange) {
  return receiveMessage(conversationId,{id,authorId:0,author:seedPeople[0],text:sampleReply[0],
    time:new Date().toISOString(),simulated:true},onChange);
}

window.addEventListener('storage',event=>{
  if (event.key===null || event.key===readBaselineKey) {
    readBaseline = undefined;
    if (event.key===null) receipts.clear();
  }
  if (event.key===null || event.key===contentKey || event.key===readBaselineKey || event.key?.startsWith(readPrefix)) {
    publishUnreadSummary();
  }
});
