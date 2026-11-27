import {icon} from '../icons.js';
import {modelFetch} from '../pairing.js';
import {language, t} from './locale.js';
import {showTextModels, rememberModelProviders, remoteModelProvider, remoteModelErrors, textModelLabel, textModelKey} from './text-models.js';
import {chartTypes, canUseChart, renderChart} from './analysis.js';
import {mountAssistantModelPicker} from './assistant-model-picker.js';
import {mountPanelResize} from './panel-resize.js';
import {recordTokenUsage} from './token-usage.js';
import {aiWorkspaceNav} from './ai-workspace.js';

const chatPrefix = 'sotto.assistant.chat.';
const sessionKey = 'sotto.assistant.active';
const historyWidthKey = 'sotto.assistant.historyWidth';
const historyCollapsedKey = 'sotto.assistant.historyCollapsed';
const newChatTitle = t('新对话', 'New chat');
const sendLabel = t('发送','Send');
const retryLabel = t('重试','Retry');
const maxFiles = 4;
const maxFileBytes = 480_000;
const maxDocumentBytes = 8 * 1024 * 1024;
const maxFileText = 120_000;
const maxMessage = 8_000;
const maxHistory = 20;
const numberFormat = new Intl.NumberFormat(language,{maximumSignificantDigits:12});
const statisticLabels = {
  count:t('数值行','Numeric rows'),sum:t('总和','Total'),average:t('平均','Average'),
  min:t('最小值','Minimum'),max:t('最大值','Maximum'),missingOrNonNumeric:t('空值或非数值','Empty or nonnumeric'),
};
const documentExtensions = ['.pdf','.xlsx'];
const extensions = ['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.log', ...documentExtensions];
const pairMessage = t('连接到 Mac 后可以使用模型。', 'Pair with your Mac to use models.');
const errors = {
  ...remoteModelErrors,
  assistant_busy: t('模型正在处理另一项任务，请稍后重试。', 'The model is busy. Try again shortly.'),
  assistant_profile_unavailable: t('这个助手已被移除。请另开一个对话。','This assistant was removed. Start a new chat.'),
  assistant_agent_unavailable: t('无法启动这个 Agent，请检查本机安装。','Could not start this agent. Check its local installation.'),
  assistant_agent_auth_required: t('这个 Agent 需要自己的授权。请查看 Agents 页。','This agent needs separate authorization. See the Agents page.'),
  assistant_agent_busy: t('Agent 正在回复另一条消息。','The agent is replying to another message.'),
  assistant_agent_attachments_unsupported: t('这个 Agent 暂时只接收文字。','This agent currently accepts text only.'),
  assistant_agent_permission_denied: t('这个 Agent 请求了超出当前对话权限的操作。','This agent requested an operation outside this chat’s permissions.'),
  assistant_model_unavailable: t('所选模型不可用，请刷新模型列表。', 'The selected model is unavailable. Refresh the model list.'),
  assistant_unavailable: t('Pi 助手暂时不可用，请确认本机服务已启动。', 'The Pi assistant is unavailable. Check that the local service is running.'),
  assistant_not_installed: t('本机服务还没有安装 Pi。', 'Pi is missing from the local service.'),
  assistant_timeout: t('分析超时了，可以缩小文件范围或尝试其他模型。', 'The request timed out. Try a smaller file or another model.'),
  assistant_invalid_messages: t('无法读取当前请求，请缩短消息或检查文件格式。', 'The request could not be read. Shorten the message or check the file format.'),
  assistant_invalid_file: t('附件内容或文件名无法读取，请检查后重新添加。', 'Check the file name and contents, then attach it again.'),
  assistant_file_too_large: t('附件超过可读取的大小或页数范围。','The attachment exceeds the supported size or page limit.'),
  assistant_file_encrypted: t('文件已加密，请添加解锁后的副本。','The file is encrypted. Attach an unlocked copy.'),
  assistant_file_no_text: t('文件里没有可提取的文字或数据。','The file contains no extractable text or data.'),
  assistant_file_format_unavailable: t('Mac 上暂未安装此文件格式的解析支持。','Support for this file format is unavailable on the Mac.'),
};

function node(tag, className = '', text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function button(label, className = '', symbol = '', compact = false) {
  const element = node('button', className);
  element.type = 'button';
  if (symbol) element.innerHTML = icon(symbol, 18);
  if (compact) {
    element.title = label;
    element.setAttribute('aria-label', label);
  } else {
    element.append(document.createTextNode(label));
  }
  return element;
}

const uid = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const titleFor = text => text.trim().replace(/\s+/g, ' ').slice(0, 48) || newChatTitle;
const makeChat = () => ({id:uid(), title:newChatTitle, updatedAt:Date.now(), messages:[]});

function loadChat(key) {
  try {
    const chat = JSON.parse(localStorage.getItem(key));
    if (chat?.id === key.slice(chatPrefix.length) && typeof chat.title === 'string' &&
        Array.isArray(chat.messages) && chat.messages.every(message =>
          ['user','assistant'].includes(message?.role) && typeof message.text === 'string')) return chat;
  } catch {}
  return null;
}

function readChats() {
  try {
    return Object.keys(localStorage).filter(key=>key.startsWith(chatPrefix)).map(loadChat).filter(Boolean);
  } catch { return []; }
}

function appendInline(parent, line) {
  for (const fragment of line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)) {
    if (fragment.startsWith('**') && fragment.endsWith('**')) parent.append(node('strong','',fragment.slice(2,-2)));
    else if (fragment.startsWith('`') && fragment.endsWith('`')) parent.append(node('code','',fragment.slice(1,-1)));
    else parent.append(document.createTextNode(fragment));
  }
}

function formatReply(text) {
  const article = node('div','sa-reply');
  for (const [index, block] of text.split(/^```[^\n]*\n|^```\s*$/gm).entries()) {
    if (index % 2) {
      const code = node('pre');
      code.append(node('code','',block.trimEnd()));
      article.append(code);
      continue;
    }
    let paragraph, list;
    for (const line of block.split('\n')) {
      const heading = line.match(/^#{1,6}\s+(.+)$/);
      const item = line.match(/^\s*(?:([-*+])|(\d+)\.)\s+(.+)$/);
      if (!line.trim()) { paragraph = list = null; continue; }
      if (heading) {
        const label = node('h3');
        appendInline(label,heading[1]);
        article.append(label);
        paragraph = list = null;
      } else if (item) {
        const tag = item[2] ? 'ol' : 'ul';
        if (list?.localName !== tag) {
          list = node(tag);
          if (item[2]) list.start = Number(item[2]);
          article.append(list);
        }
        const entry = node('li');
        appendInline(entry,item[3]);
        list.append(entry);
        paragraph = null;
      } else {
        list = null;
        if (!paragraph) {
          paragraph = node('p');
          article.append(paragraph);
        } else paragraph.append(document.createElement('br'));
        appendInline(paragraph,line);
      }
    }
  }
  return article;
}

function prepareContext(messages) {
  const projected = [];
  const files = new Map();
  let budget = maxFileText;
  let omitted = false;
  for (const message of messages.slice(-maxHistory).reverse()) {
    const attachments = [];
    for (const file of message.attachments ?? []) {
      const key = file.name + '\0' + file.text;
      if (files.has(key)) continue;
      if (files.size >= maxFiles || file.text.length > budget) {
        omitted = true;
        continue;
      }
      files.set(key,true);
      budget -= file.text.length;
      attachments.push(file);
    }
    const text = Array.from(message.text).slice(0,12_000).join('');
    if (text.trim() || attachments.length) projected.push({role:message.role, text, ...(attachments.length ? {attachments} : {})});
  }
  return {messages:projected.reverse(), omitted};
}

async function readAssistantReply(response,onEvent) {
  if (!response.headers.get('Content-Type')?.includes('application/x-ndjson') || !response.body) return response.json();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '', result;
  try {
    while (true) {
      const {value,done} = await reader.read();
      buffer += value || '';
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'done' || event.type === 'error') result = event;
        else onEvent(event);
      }
      if (done) return result;
    }
  } finally {
    reader.releaseLock();
  }
}

function cleanCharts(charts) {
  if (!Array.isArray(charts)) return [];
  return charts.slice(0,3).filter(chart=>
    typeof chart?.title === 'string' && chart.title.trim() && Object.hasOwn(chartTypes,chart.type) &&
    Array.isArray(chart.rows) && chart.rows.length <= 80 &&
    chart.rows.every(row=>typeof row?.label === 'string' && Number.isFinite(row.value)) &&
    canUseChart(chart.type,chart.rows));
}

export function createAssistant({onDictate, onSaveNote, onSaveChart, onModelSettings, notify}) {
  const chat = node('section','sa-page');
  chat.setAttribute('aria-labelledby','sa-title');
  const rail = node('aside','sa-history');
  rail.id = 'sa-history';
  rail.setAttribute('aria-label',t('AI 对话历史','AI chat history'));
  const railTop = node('div','sa-history-head');
  const railTitle = node('h2','',t('对话历史','History'));
  const start = button(newChatTitle,'sa-new','plus');
  const closeHistory = button(t('关闭历史','Close history'),'sa-icon sa-history-close','x',true);
  railTop.append(railTitle,closeHistory,start);
  const list = node('div','sa-thread-list');
  rail.append(railTop,list);

  const room = node('div','sa-room');
  const top = node('header','sa-topline');
  const history = button(t('对话历史','History'),'sa-icon sa-history-toggle','sidebar',true);
  history.setAttribute('aria-controls',rail.id);
  history.setAttribute('aria-expanded','false');
  const heading = node('h1','','Sotto AI');
  heading.id = 'sa-title';
  heading.tabIndex = -1;
  const threadName = node('span','sa-thread-name');
  const agentName = node('span','sa-profile');
  const topNew = button(newChatTitle,'sa-icon sa-top-new','plus',true);
  const topActions = node('div','sa-top-actions');
  topActions.innerHTML = aiWorkspaceNav('assistant');
  const features = topActions.firstElementChild;
  topActions.prepend(topNew);
  const titles = node('div','sa-top-titles');
  titles.append(heading,agentName,threadName);
  top.append(history,titles,topActions);
  const body = node('div','sa-body');
  const empty = node('div','sa-empty');
  const greeting = node('h2','',t('今天想做什么？','What would you like to work on?'));
  const quick = node('div','sa-quick');
  const analyze = button(t('分析文件','Analyze a file'),'sa-quick-action','document');
  const draft = button(t('整理草稿','Polish a draft'),'sa-quick-action','wave');
  quick.append(analyze,draft);
  empty.append(greeting,quick);
  const turns = node('div','sa-turns');
  turns.setAttribute('aria-label',t('对话内容','Conversation'));
  body.append(empty,turns);

  const composer = node('form','sa-composer');
  const attachmentList = node('div','sa-attachments');
  const input = node('textarea','sa-input');
  input.rows = 2;
  input.maxLength = maxMessage;
  input.setAttribute('aria-label',t('发消息给 Sotto AI','Message Sotto AI'));
  input.setAttribute('data-orb-input','');
  input.placeholder = t('问 Sotto AI…','Ask Sotto AI…');
  const toolbar = node('div','sa-tools');
  const attach = button(t('添加文件','Attach files'),'sa-icon sa-attach','plus',true);
  attach.title = t('添加 PDF、XLSX、CSV、TSV、JSON 或文本','Attach PDF, XLSX, CSV, TSV, JSON or text');
  const chooser = node('input','sa-file-input');
  chooser.type = 'file';
  chooser.multiple = true;
  chooser.accept = extensions.join(',');
  chooser.hidden = true;
  const model = node('select','sa-model');
  const picker = mountAssistantModelPicker(model,onModelSettings);
  const voice = button(t('开始口述','Start dictation'),'sa-icon sa-voice','mic',true);
  const submit = button(sendLabel,'sa-icon sa-send','arrow-right',true);
  submit.type = 'submit';
  const stop = button(t('停止等待','Stop waiting'),'sa-icon sa-stop','stop',true);
  stop.hidden = true;
  toolbar.append(attach,chooser,picker.element,voice,submit,stop);
  const detail = node('div','sa-composer-detail');
  const status = node('p','sa-status');
  status.setAttribute('role','status');
  const pair = node('a','sa-pair',t('配对 Mac','Pair with Mac'));
  pair.href = '#me';
  pair.hidden = true;
  const reload = button(t('刷新模型','Refresh models'),'sa-reload');
  reload.hidden = true;
  detail.append(status,pair,reload);
  const compactConfigure = onModelSettings ? button(t('模型与密钥','Models & keys'),'sa-model-config','chip') : null;
  if (compactConfigure) {
    compactConfigure.hidden = true;
    compactConfigure.addEventListener('click',onModelSettings);
    detail.append(compactConfigure);
  }
  composer.append(attachmentList,input,toolbar,detail);
  room.append(top,body,composer);
  const divider = node('div','sa-history-divider');
  divider.tabIndex = 0;
  divider.setAttribute('role','separator');
  divider.setAttribute('aria-orientation','vertical');
  divider.setAttribute('aria-label',t('调整对话历史宽度','Resize chat history'));
  divider.setAttribute('aria-controls',rail.id);
  chat.append(rail,divider,room);

  const conversations = new Map(readChats().map(item=>[item.id,item]));
  const drafts = new Map();
  const pending = new Map();
  const issues = new Map();
  const compactHistory = matchMedia('(max-width:850px)');
  const minimumHistoryWidth = 156;
  let historyWidth = 218;
  let historyCollapsed = false;
  try {
    const savedWidth = Number(localStorage.getItem(historyWidthKey));
    if (savedWidth >= minimumHistoryWidth && savedWidth <= 355) historyWidth = savedWidth;
    historyCollapsed = localStorage.getItem(historyCollapsedKey) === '1';
  } catch {}
  chat.style.setProperty('--sa-rail',historyWidth+'px');
  const syncDivider = mountPanelResize(divider,{
    minimum:()=>minimumHistoryWidth,
    maximum:()=>Math.max(minimumHistoryWidth,Math.min(355,chat.clientWidth-390)),
    current:()=>rail.offsetWidth || historyWidth,
    change(width) {
      historyWidth=width;
      chat.style.setProperty('--sa-rail',width+'px');
    },
    commit(width) {
      try { localStorage.setItem(historyWidthKey,String(width)); } catch {}
    },
  });
  new ResizeObserver(syncDivider).observe(chat);
  let active, selectedModel = '', catalog = [], catalogStatus = '', paired = true, catalogRequest, reading = false;
  try { active = conversations.get(sessionStorage.getItem(sessionKey)); } catch {}
  active ??= makeChat();
  try { sessionStorage.setItem(sessionKey,active.id); } catch {}
  drafts.set(active.id,{text:'',attachments:[]});
  const draftFor = id => {
    if (!drafts.has(id)) drafts.set(id,{text:'',attachments:[]});
    return drafts.get(id);
  };

  function save(item) {
    item.updatedAt = Date.now();
    conversations.set(item.id,item);
    try {
      // Each conversation has its own key so separate threads can run in different tabs.
      const key = chatPrefix + item.id;
      const saved = loadChat(key);
      if (saved && saved.revision !== item.revision) throw Error();
      const next = {...item,revision:uid()};
      localStorage.setItem(key,JSON.stringify(next));
      item.revision = next.revision;
    } catch {
      notify(t('未能保存这次更改。当前内容会保留在此页。','This update could not be saved. It will stay on this page.'));
    }
  }

  function switchChat(item, moveFocus = false) {
    active = item;
    try { sessionStorage.setItem(sessionKey,item.id); } catch {}
    input.value = draftFor(item.id).text;
    hideHistory();
    render();
    if (moveFocus) (compactHistory.matches && !chat.hasAttribute('data-compact') ? heading : input).focus({preventScroll:true});
  }

  function create(moveFocus = true, {assistant,agent,label} = {}) {
    switchChat({...makeChat(),assistant,agent,label},moveFocus);
  }

  function hideHistory() {
    chat.removeAttribute('data-history');
    room.inert = false;
    syncHistory();
  }

  function syncHistory() {
    const popout = compactHistory.matches;
    const expanded = popout ? chat.hasAttribute('data-history') : !historyCollapsed;
    const label = expanded ? t('收起对话历史','Collapse history') : t('打开对话历史','Open history');
    chat.toggleAttribute('data-history-collapsed',historyCollapsed);
    history.setAttribute('aria-expanded',String(expanded));
    history.setAttribute('aria-label',label);
    history.title=label;
    syncDivider();
  }

  function renderList() {
    const items = [...conversations.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
    list.replaceChildren();
    if (!items.length) list.append(node('p','sa-history-empty',t('新对话会显示在这里','New chats appear here')));
    for (const item of items) {
      const row = node('div','sa-thread-row');
      const option = button(item.title,'sa-thread');
      option.title = item.title;
      if (item.id === active.id) option.setAttribute('aria-current','true');
      option.addEventListener('click',()=>switchChat(item,true));
      row.append(option);
      if (item.id === active.id) {
        const remove = button(t('移除','Remove'),'sa-thread-remove');
        remove.disabled = pending.has(item.id);
        remove.setAttribute('aria-label',t('移除对话 ','Remove chat ') + item.title);
        remove.addEventListener('click',()=>{
          if (!window.confirm(t('移除这段 AI 对话和它在本机保存的附件？','Remove this AI chat and its saved attachments from this device?'))) return;
          try { localStorage.removeItem(chatPrefix+item.id); }
          catch { notify(t('无法移除这段对话。','Could not remove this conversation.')); return; }
          conversations.delete(item.id);
          drafts.delete(item.id);
          issues.delete(item.id);
          create(false);
          (compactHistory.matches ? history : start).focus({preventScroll:true});
        });
        row.append(remove);
      }
      list.append(row);
    }
  }

  function renderFiles() {
    const files = draftFor(active.id).attachments;
    attachmentList.replaceChildren();
    for (const file of files) {
      const chip = node('span','sa-attachment');
      const name = node('span','',file.name);
      name.title = file.name;
      const remove = button(t('移除 ','Remove ') + file.name,'sa-remove-file','x',true);
      remove.addEventListener('click',()=>{
        draftFor(active.id).attachments = files.filter(item=>item!==file);
        renderFiles();
        updateControls();
        (attachmentList.querySelector('button') ?? attach).focus({preventScroll:true});
      });
      chip.append(name,remove);
      attachmentList.append(chip);
    }
  }

  function chartFigure(chart) {
    const figure = node('figure','sa-chart');
    const caption = node('figcaption');
    const saveButton = button(t('保存到图表库','Save chart'),'sa-secondary');
    caption.append(node('b','',chart.title),saveButton);
    const plot = node('div','sa-plot');
    plot.innerHTML = renderChart(chart,{animate:false,viewport:{width:500,height:200}});
    if (chart.saved) saveButton.disabled = true;
    const item = active;
    saveButton.addEventListener('click',()=>{
      try {
        onSaveChart(chart);
        chart.saved = true;
        saveButton.disabled = true;
        saveButton.textContent = t('已保存','Saved');
        save(item);
      } catch {}
    });
    if (chart.saved) saveButton.textContent = t('已保存','Saved');
    figure.append(caption,plot);
    return figure;
  }

  function assistantTurn(item) {
    const turn = node('article','sa-message sa-answer');
    turn.append(node('h2','sa-role','Sotto AI'),formatReply(item.text));
    const used = (item.tools ?? []).filter(tool=>typeof tool?.name === 'string');
    if (used.length) {
      const sources = [...new Set(used.map(tool=>tool.attachment).filter(name=>typeof name === 'string' && name))];
      const tools = node('details','sa-tool-trace');
      tools.append(node('summary','',t('分析依据','Analysis sources')));
      const trace = node('ul');
      for (const name of sources) trace.append(node('li','',name));
      if (!sources.length) trace.append(node('li','',t('已运行本地文件工具','Local file tools ran')));
      tools.append(trace);
      const displayedStatistics = new Set();
      for (const tool of used) {
        const statistics = tool.statistics;
        if (tool.name !== 'analyze_table' || typeof statistics?.column !== 'string') continue;
        const key = JSON.stringify([tool.attachment,statistics]);
        if (displayedStatistics.has(key)) continue;
        displayedStatistics.add(key);
        const block = node('div','sa-statistics');
        block.append(node('b','',t('本地计算','Local calculation')+' · '+statistics.column));
        const values = node('dl');
        for (const [key,label] of Object.entries(statisticLabels)) {
          if (!Number.isFinite(statistics[key])) continue;
          const term = node('div');
          term.append(node('dt','',label),node('dd','',numberFormat.format(statistics[key])));
          values.append(term);
        }
        block.append(values);
        tools.append(block);
      }
      turn.append(tools);
    }
    for (const chart of cleanCharts(item.charts)) turn.append(chartFigure(chart));
    const actions = node('div','sa-message-actions');
    const copy = button(t('复制','Copy'),'sa-secondary','copy');
    copy.addEventListener('click',async()=>{
      try {
        await navigator.clipboard.writeText(item.text);
        notify(t('已复制','Copied'));
      } catch { notify(t('复制失败，可以选中正文手动复制。','Couldn’t copy. Select the reply to copy it manually.')); }
    });
    const note = button(t('存为笔记','Save as note'),'sa-secondary','document');
    note.disabled = Boolean(item.noteSaved);
    if (item.noteSaved) note.textContent = t('已存为笔记','Saved to Notes');
    const thread = active;
    note.addEventListener('click',async()=>{
      note.disabled = true;
      try {
        await onSaveNote(item.text,item.model);
        item.noteSaved = true;
        note.textContent = t('已存为笔记','Saved to Notes');
        save(thread);
      } catch {
        note.disabled = false;
        notify(t('无法保存笔记。','Could not save the note.'));
      }
    });
    actions.append(copy,note);
    turn.append(actions);
    return turn;
  }

  function renderTurns(scroll = true) {
    const previousScroll = body.scrollTop;
    const hasTurns = Boolean(active.messages.length);
    empty.hidden = hasTurns;
    turns.hidden = !hasTurns;
    chat.toggleAttribute('data-empty',!hasTurns);
    threadName.textContent = hasTurns ? active.title : '';
    threadName.hidden = !hasTurns;
    agentName.hidden = !active.label;
    agentName.textContent = active.label ?? '';
    turns.replaceChildren();
    for (const message of active.messages) {
      if (message.role === 'assistant') {
        turns.append(assistantTurn(message));
        continue;
      }
      const turn = node('article','sa-message sa-question');
      turn.append(node('h2','sa-role',t('你','You')),node('p','',message.text));
      if (message.attachments?.length) {
        const names = node('ul','sa-sent-files');
        for (const file of message.attachments) names.append(node('li','',file.name));
        turn.append(names);
      }
      turns.append(turn);
    }
    const process = pending.get(active.id);
    if (process) {
      turns.append(process.preview);
      paintProgress(process);
    }
    if (scroll) body.scrollTop = body.scrollHeight;
    else body.scrollTop = previousScroll;
  }

  function paintProgress(progress) {
    if (progress.partial) {
      progress.preview.removeAttribute('role');
      progress.preview.replaceChildren(formatReply(progress.partial));
    } else {
      progress.preview.setAttribute('role','status');
      progress.preview.replaceChildren(node('span','sa-thinking-dot'),
        document.createTextNode(progress.detail || t('正在思考…','Thinking…')));
    }
  }

  function onStreamEvent(id,progress,event) {
    if (event.type === 'delta' && typeof event.text === 'string') progress.partial += event.text;
    else if (event.type === 'reset') progress.partial = '';
    else if (event.type === 'tool') progress.detail = t('正在读取附件…','Reading attachments…');
    else return;
    if (active.id !== id || progress.frame) return;
    progress.frame = requestAnimationFrame(()=>{
      progress.frame = 0;
      if (active.id !== id) return;
      const following = body.scrollHeight - body.clientHeight - body.scrollTop < 90;
      paintProgress(progress);
      if (following) body.scrollTop = body.scrollHeight;
    });
  }

  function updateControls() {
    const busy = pending.has(active.id);
    const current = draftFor(active.id);
    const retry = !current.text.trim() && !current.attachments.length && active.messages.at(-1)?.role === 'user' && !busy;
    const external = Boolean(active.agent && active.agent !== 'pi');
    const issue = issues.get(active.id);
    submit.title = retry ? retryLabel : sendLabel;
    submit.setAttribute('aria-label',submit.title);
    submit.hidden = busy;
    submit.disabled = reading || (!external && !model.value) || (!retry && !current.text.trim() && !current.attachments.length);
    stop.hidden = !busy;
    model.disabled = !catalog.length || busy;
    picker.sync();
    picker.element.hidden = external;
    attach.hidden = analyze.hidden = external;
    attach.disabled = reading || current.attachments.length >= maxFiles;
    status.textContent = reading ? t('正在读取所选文件…','Reading selected files…') : issue || (!external && catalogStatus) || '';
    status.hidden = !status.textContent;
    pair.hidden = external || paired;
    reload.hidden = external || Boolean(catalog.length) || !paired || !catalogStatus || Boolean(catalogRequest);
  }

  function render() {
    renderList();
    renderTurns();
    renderFiles();
    updateControls();
  }

  async function refreshModels() {
    if (catalogRequest) return catalogRequest;
    catalogRequest = (async()=>{
      if (!catalog.length) catalogStatus = t('正在读取模型…','Checking available models…');
      updateControls();
      try {
        const response = await modelFetch('/api/assistant/models');
        paired = response.status !== 403;
        if (!paired) {
          catalog = [];
          catalogStatus = pairMessage;
        } else {
          if (!response.ok) throw Error();
          const data = await response.json();
          rememberModelProviders(data);
          catalog = data.models?.filter(name=>typeof name==='string') ?? [];
          catalogStatus = catalog.length ? '' : t('当前没有可用模型。','No models are available.');
        }
      } catch {
        catalogStatus = t('暂时连不上模型服务。','Could not reach the model service.');
      } finally {
        if (catalog.length) showTextModels(model,catalog,catalog.includes(selectedModel) ? selectedModel : undefined);
        else model.replaceChildren(new Option(t('模型','Model'),''));
        selectedModel = model.value;
        picker.setOptions();
        catalogRequest = null;
        updateControls();
      }
    })();
    return catalogRequest;
  }

  async function readFile(file,extension) {
    if (!documentExtensions.includes(extension)) {
      if (file.size > maxFileBytes) throw RangeError();
      return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    }
    if (file.size > maxDocumentBytes) throw RangeError();
    const response = await modelFetch('/api/assistant/attachment',{
      method:'POST',headers:{'Content-Type':'application/octet-stream','X-Sotto-Attachment':extension},
      body:file,signal:AbortSignal.timeout(35_000)
    });
    const data = await response.json().catch(()=>null);
    if (!response.ok || typeof data?.text !== 'string') throw new Error(requestError(response,data));
    return data.text;
  }

  async function selectFiles(selected) {
    if (active.agent && active.agent !== 'pi') {
      notify(errors.assistant_agent_attachments_unsupported);
      return;
    }
    if (reading) return;
    const thread = active.id;
    const current = draftFor(thread);
    const problems = [];
    reading = true;
    updateControls();
    try {
      for (const file of selected) {
        if (current.attachments.length >= maxFiles) {
          problems.push(t('每次最多添加 4 个文件。','Attach up to 4 files per message.'));
          break;
        }
        const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
        if (!extensions.includes(ext)) {
          problems.push(t('暂不支持 ','Unsupported file type: ')+file.name);
          continue;
        }
        try {
          const text = await readFile(file,ext);
          if (text.includes('\0') || Array.from(file.name).length > 180) throw TypeError();
          if (!text.trim()) {
            problems.push(t('文件没有可分析的文字 ','No readable text in ')+file.name);
            continue;
          }
          if (current.attachments.reduce((total,item)=>total+item.text.length,text.length) > maxFileText) throw RangeError();
          if (!current.attachments.some(item=>item.name===file.name&&item.text===text)) current.attachments.push({name:file.name,text});
        } catch (error) {
          const problem = error instanceof RangeError ? errors.assistant_file_too_large :
            documentExtensions.includes(ext) && error.message ? error.message :
            t('无法读取附件文字。','Could not read the attachment.');
          problems.push(file.name+' · '+problem);
        }
      }
    } finally {
      reading = false;
      issues.set(thread,problems.join(' '));
      chooser.value = '';
      renderFiles();
      updateControls();
    }
  }

  function requestError(response,data) {
    if (Object.hasOwn(errors,data?.error)) return errors[data.error];
    if (response.status===403) return pairMessage;
    if (response.status===413) return t('请求太大了，请减少附件或缩短对话。','The request is too large. Remove attachments or shorten the chat.');
    if (response.status===429) return errors.assistant_busy;
    return t('这次请求没有完成，可以重试或切换模型。','This request did not finish. Retry or choose another model.');
  }

  async function send() {
    if (submit.disabled || pending.has(active.id)) return;
    const item = active;
    const current = draftFor(item.id);
    const modelName = model.value;
    const provider = remoteModelProvider(modelName);
    const message = current.text.trim();
    if (message || current.attachments.length) {
      const text = message || t('请分析我添加的文件。','Please analyze the attached files.');
      if (!item.messages.length) item.title = message ? titleFor(text) : current.attachments[0].name;
      item.messages.push({role:'user',text,attachments:current.attachments});
      drafts.set(item.id,{text:'',attachments:[]});
      input.value = '';
      save(item);
    }
    const context = prepareContext(item.messages);
    const controller = new AbortController();
    const progress = {controller,partial:'',preview:node('div','sa-in-progress')};
    pending.set(item.id,progress);
    issues.set(item.id,context.omitted
      ? t('本次只带入最近的附件，较早文件可重新添加。','The latest files were included. Attach older files again if needed.') : '');
    render();
    try {
      const response = await modelFetch('/api/assistant',{
        method:'POST', headers:{'Content-Type':'application/json','Accept':'application/x-ndjson'},
        body:JSON.stringify({model:modelName,language,consent:Boolean(provider),messages:context.messages,
          assistant:item.assistant,agent:item.agent,agentConsent:Boolean(item.agent && item.agent!=='pi')}),
        signal:controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(()=>null);
        issues.set(item.id,requestError(response,data));
        if (response.status === 403) refreshModels();
        return;
      }
      const data = await readAssistantReply(response,event=>onStreamEvent(item.id,progress,event));
      if (data?.error) {
        issues.set(item.id,requestError(response,data));
        return;
      }
      if (typeof data?.text !== 'string' || !data.text.trim()) throw Error();
      recordTokenUsage(data.usage);
      item.messages.push({role:'assistant',text:data.text,model:data.model || modelName,
        tools:Array.isArray(data.tools) ? data.tools : [], charts:cleanCharts(data.charts)});
      save(item);
    } catch {
      issues.set(item.id,controller.signal.aborted ? t('已停止等待，可以重试。','Stopped waiting. You can retry.') :
        t('模型暂未返回回复，可以重试。','The model did not return a reply. You can retry.'));
    } finally {
      cancelAnimationFrame(progress.frame || 0);
      pending.delete(item.id);
      if (active.id === item.id) render();
      else renderList();
    }
  }

  start.addEventListener('click',()=>create());
  topNew.addEventListener('click',()=>create());
  history.addEventListener('click',()=>{
    if (compactHistory.matches) {
      room.inert = chat.toggleAttribute('data-history');
      if (room.inert) start.focus({preventScroll:true});
    } else {
      historyCollapsed = !historyCollapsed;
      try { localStorage.setItem(historyCollapsedKey,historyCollapsed?'1':'0'); } catch {}
    }
    syncHistory();
  });
  compactHistory.addEventListener('change',hideHistory);
  closeHistory.addEventListener('click',()=>{hideHistory();history.focus();});
  chat.addEventListener('keydown',event=>{
    if (event.key === 'Escape' && chat.hasAttribute('data-history')) {hideHistory();history.focus();}
  });
  attach.addEventListener('click',()=>chooser.click());
  analyze.addEventListener('click',()=>chooser.click());
  chooser.addEventListener('change',()=>selectFiles([...chooser.files]));
  draft.addEventListener('click',()=>prefill(t('请整理这段草稿，保留原意和关键细节：\n\n','Polish this draft while preserving the original meaning and key details:\n\n')));
  voice.addEventListener('click',onDictate);
  reload.addEventListener('click',refreshModels);
  model.addEventListener('change',()=>{
    selectedModel = model.value;
    updateControls();
  });
  input.addEventListener('input',()=>{
    draftFor(active.id).text = input.value;
    updateControls();
  });
  input.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing && event.keyCode!==229 && matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      if (!submit.disabled && !submit.hidden) composer.requestSubmit();
    }
  });
  composer.addEventListener('submit',event=>{event.preventDefault();send();});
  stop.addEventListener('click',()=>pending.get(active.id)?.controller.abort());
  room.addEventListener('dragover',event=>{
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    room.setAttribute('data-dropping','');
  });
  room.addEventListener('dragleave',event=>{
    if (!room.contains(event.relatedTarget)) room.removeAttribute('data-dropping');
  });
  room.addEventListener('drop',event=>{
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    room.removeAttribute('data-dropping');
    selectFiles([...event.dataTransfer.files]);
  });
  const refreshVisibleModels = ()=>{if(chat.isConnected)refreshModels();};
  window.addEventListener('sotto-model-catalog-change',refreshVisibleModels);
  window.addEventListener('focus',refreshVisibleModels);
  function applyModelPreference() {
    selectedModel = '';
    refreshVisibleModels();
  }
  window.addEventListener('sotto-text-model-change',applyModelPreference);
  window.addEventListener('storage',event=>{
    if(event.key===textModelKey || event.key===null)applyModelPreference();
    if (!event.key?.startsWith(chatPrefix)) return;
    const id = event.key.slice(chatPrefix.length);
    const next = loadChat(event.key);
    if (pending.has(id)) return;
    if (next) conversations.set(id,next);
    else conversations.delete(id);
    if (id === active.id) {
      if (next) {
        active = next;
        renderTurns(false);
        updateControls();
      } else {
        drafts.delete(id);
        issues.delete(id);
        create(false);
      }
    }
    renderList();
  });

  function prefill(text) {
    const current = draftFor(active.id);
    const value = current.text.trim() ? [current.text,text].join('\n\n') : text;
    current.text = input.value = value.slice(0,maxMessage);
    input.focus({preventScroll:true});
    input.setSelectionRange(input.value.length,input.value.length);
    updateControls();
  }

  return {
    element:chat,
    show() {features.open=false;syncHistory();render();refreshModels();},
    setCompact(compact) {
      hideHistory();
      features.open = false;
      picker.close();
      if (compactConfigure) compactConfigure.hidden = !compact;
      chat.toggleAttribute('data-compact',compact);
      chat.setAttribute('aria-labelledby',compact ? 'ws-quick-title' : heading.id);
    },
    focusComposer() {input.focus({preventScroll:true});},
    newChat() {create();},
    prefill,
    startWith(text,files=[],options={}) {
      create(false,options);
      draftFor(active.id).attachments=files;
      renderFiles();
      prefill(text);
    },
  };
}
