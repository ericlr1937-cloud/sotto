import {icon} from '../icons.js';
import {modelFetch} from '../pairing.js';
import {language,locale,t} from './locale.js';
import {mountImageGeneration} from './image-generation.js';
import {rememberModelProviders,remoteModelErrors,remoteModelProvider,showTextModels,textModelLabel} from './text-models.js';

export const aiWorkspaceViews = {
  assistant:t('对话','Chat'),
  'ai-images':t('生图','Images'),
  'ai-agents':'Agents',
  'ai-config':t('模型','Models'),
  'ai-assistants':t('助手','Assistants'),
  'ai-extensions':t('能力扩展','Extensions'),
  'ai-tasks':t('定时任务','Schedules'),
  'assistant-captures':t('快照','Snapshots'),
};

export function aiWorkspaceNav(current) {
  const label=t('工具','Tools');
  return '<details class="ai-workspace-switcher">'+
    '<summary class="ai-workspace-trigger">'+label+icon('chevron-down',13)+'</summary>'+
    '<nav class="ai-workspace-nav" aria-label="'+t('Sotto AI 工具','Sotto AI tools')+'">'+
    Object.entries(aiWorkspaceViews).map(([id,name])=>'<a href="#'+id+'"'+
      (current===id?' aria-current="page"':'')+'>'+name+'</a>').join('')+'</nav></details>';
}

document.addEventListener('click',event=>{
  for(const switcher of document.querySelectorAll('.ai-workspace-switcher[open]')){
    const link=event.target.closest('.ai-workspace-nav a');
    if(switcher.contains(event.target)&&!link)continue;
    if(link?.hash===location.hash)switcher.querySelector('summary').focus();
    switcher.open=false;
  }
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const switcher=document.querySelector('.ai-workspace-switcher[open]');
  if(!switcher)return;
  const hadFocus=switcher.contains(document.activeElement);
  switcher.open=false;
  if(hadFocus)switcher.querySelector('summary').focus();
});

const labels = {
  name:t('名称','Name'), description:t('简介','Description'), edit:t('编辑','Edit'), save:t('保存','Save'),
  remove:t('移除','Remove'), cancel:t('取消','Cancel'), openChat:t('开始对话','Start chat'),
  loading:t('正在读取…','Loading…'), refresh:t('刷新','Refresh'), enabled:t('启用','Enabled'),
};
const statusNames = {
  queued:t('等待运行','Queued'), running:t('运行中','Running'),
  succeeded:t('已完成','Complete'), failed:t('未完成','Failed'),
};
const scheduleErrors = {
  schedule_invalid_timezone:t('请输入有效的 IANA 时区，例如 Asia/Shanghai。','Enter an IANA time zone such as Asia/Shanghai.'),
  schedule_storage_unavailable:t('无法读取或保存定时任务。','Could not access scheduled tasks.'),
  schedule_busy:t('此任务正在处理，请稍后再试。','This task is in progress. Try again shortly.'),
  schedule_interrupted:t('上次运行遇到服务关闭。','The service stopped during this run.'),
  schedule_unavailable:t('定时服务未启动。','The scheduler has not started.'),
  schedule_not_found:t('这个任务已移除。','This task has been removed.'),
  schedule_limit:t('已达到任务数量上限。','Task limit reached.'),
  schedule_run_failed:t('运行失败，请检查所选模型。','Run failed. Check the selected model.'),
  assistant_empty_response:t('模型未返回内容。','The model returned an empty reply.'),
  assistant_model_unavailable:t('所选模型当前不可用。','The model is currently unavailable.'),
};
const titleText = {
  'ai-agents':t('从本机可用的运行环境开始对话。第三方 Agent 使用各自的账号。','Start a chat with an installed runtime. Third-party agents use their own accounts.'),
  'ai-assistants':t('把常用的工作方式保存成助手，下次直接开始。','Save instructions for recurring work and start with them in a new chat.'),
  'ai-extensions':t('管理助手的技能和可手动调用的 MCP 工具。','Manage assistant skills and run MCP tools on demand.'),
  'ai-tasks':t('本机服务运行时，按设定时间执行提示词。结果保存在此页。','Run prompts on schedule while the local service is running. Results are saved here.'),
};
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const weekdays = Array.from({length:7},(_,day)=>new Intl.DateTimeFormat(language,{weekday:'long',timeZone:'UTC'}).format(Date.UTC(2024,0,1+day)));
const nameOf = item => (language==='en'&&item.nameEn)||item.name;
const introOf = item => (language==='en'&&item.descriptionEn)||item.description||'';
const localizedFields = (item,name,description) => language==='en'&&item.nameEn
  ? {nameEn:name,descriptionEn:description} : {name,description};
const taskTime = (value,timeZone) => new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone}).format(new Date(value));

function element(tag,className,text) {
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text)node.textContent=text;
  return node;
}

function button(text,action,{primary=false,symbol}={}) {
  const node=element('button',primary?'set-profile-primary':'');
  node.type='button';
  if(symbol)node.innerHTML=icon(symbol,15);
  node.append(document.createTextNode(text));
  if(action)node.onclick=action;
  return node;
}

function field(text,control) {
  const node=element('label','ai-workspace-field');
  node.append(element('span','',text),control);
  return node;
}

function textField(value='',{multiline=false,required=false,maxLength=120,type='text'}={}) {
  const node=element(multiline?'textarea':'input');
  if(multiline)node.rows=4;
  else node.type=type;
  node.value=value;
  node.maxLength=maxLength;
  node.required=required;
  return node;
}

function checkField(label,checked) {
  const input=element('input');
  input.type='checkbox';
  input.checked=Boolean(checked);
  const node=element('label','ai-workspace-check');
  node.append(input,document.createTextNode(label));
  return {node,input};
}

function selectField(options,current) {
  const node=element('select');
  node.append(...options.map(([id,label])=>new Option(label,id)));
  node.value=current;
  return node;
}

function badge(text,good=false) {
  return element('small','ai-workspace-badge'+(good?' is-good':''),text);
}

function empty(text) {
  return element('p','ai-workspace-empty',text);
}

function createSection(parent,label,action) {
  const section=element('section','ai-workspace-section');
  const head=element('header','ai-workspace-section-head');
  head.append(element('h2','',label));
  if(action)head.append(action);
  const rows=element('div','ai-workspace-rows');
  section.append(head,rows);
  parent.append(section);
  return rows;
}

function card(rows,title,subtitle,state,actions,symbol,details) {
  const row=element('article','ai-workspace-card');
  const content=element('div','ai-workspace-card-copy');
  const head=element('div','ai-workspace-card-title');
  head.append(element('h3','',title));
  if(state)head.append(state);
  content.append(head);
  if(subtitle)content.append(element('p','',subtitle));
  const controls=element('div','ai-workspace-actions');
  controls.append(...actions);
  row.append(content,controls);
  if(symbol){
    const mark=element('span','ai-workspace-mark');
    mark.innerHTML=icon(symbol,19);
    row.prepend(mark);
    row.classList.add('has-mark');
  }
  if(details)row.append(details);
  rows.append(row);
  return row;
}

function errorMessage(error) {
  const message=error?.message;
  if (message==='profile_local_required') return t('请在 Mac 本机打开 Sotto 以管理此处的配置。','Open Sotto on the Mac to manage these settings.');
  if (message==='assistant_profile_unavailable') return t('这个助手已移除。请先给任务选择其他助手。','This assistant was removed. Choose another assistant for this task.');
  if (message==='assistant_busy') return t('模型正在处理另一项任务。','The model is busy with another request.');
  if(Object.hasOwn(scheduleErrors,message))return scheduleErrors[message];
  if(message?.startsWith('schedule_invalid_'))return t('检查任务中的名称、提示词、模型和运行时间。','Check the task name, prompt, model, and run time.');
  return remoteModelErrors[message] ?? message ?? t('目前无法连接本机服务。','Could not reach the local service.');
}

export function mountAIWorkspace(panel,view,{startChat,askAboutResult,notify}) {
  if(view==='ai-images')return mountImageGeneration(panel);
  const controller=new AbortController();
  const {signal}=controller;
  const api=view==='ai-tasks'?'/api/ai/tasks':view==='ai-agents'?'/api/ai/agents':'/api/ai/workspace';
  let store,profiles,dialog,busy=false,timer;
  const head=element('header','set-profile-heading ai-workspace-heading');
  const title=element('h1','',aiWorkspaceViews[view]);
  title.tabIndex=-1;
  const headline=element('div');
  headline.append(title,element('p','',titleText[view]));
  const controls=element('div','ai-workspace-actions');
  const status=element('p','ai-workspace-status',labels.loading);
  status.setAttribute('role','status');
  const content=element('div','ai-workspace-content');
  head.append(headline,controls,status);
  panel.append(head,content);

  async function request(path,data) {
    const response=await modelFetch(path,data?
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal}:{signal});
    const value=await response.json();
    if(!response.ok)throw Error(value.error);
    return value;
  }

  function update(value) {
    if(signal.aborted)return;
    store=value;
    const expanded=new Set([...content.querySelectorAll('details[open]')].map(node=>node.dataset.id));
    content.replaceChildren();
    controls.replaceChildren();
    if(view==='ai-agents') showAgents();
    if(view==='ai-assistants') showAssistants();
    if(view==='ai-extensions') showExtensions();
    if(view==='ai-tasks') showTasks();
    for(const node of content.querySelectorAll('details'))node.open||=expanded.has(node.dataset.id);
  }

  async function load({quiet=false}={}) {
    if(busy||signal.aborted)return;
    busy=true;
    try {
      const value=await request(api);
      if(signal.aborted)return;
      if(!quiet||JSON.stringify(value)!==JSON.stringify(store))update(value);
      status.textContent='';
    } catch(error) {
      if(signal.aborted||quiet)return;
      status.textContent=errorMessage(error);
      if(!controls.children.length)controls.append(button(labels.refresh,()=>void load()));
    } finally {busy=false;}
  }

  async function change(data,trigger) {
    if(busy||signal.aborted)return false;
    busy=true;
    if(trigger)trigger.disabled=true;
    try {
      const value=await request(api,data);
      update(value);
      status.textContent='';
      return true;
    } catch(error) {
      if(!signal.aborted&&!dialog?.open)status.textContent=errorMessage(error);
      if(!signal.aborted&&dialog?.open)throw error;
      return false;
    } finally {
      busy=false;
      if(trigger)trigger.disabled=false;
    }
  }

  function formDialog(heading,fields,onSubmit,{submitLabel=labels.save,afterOpen}={}) {
    const modal=element('dialog','set-profile-dialog ai-workspace-dialog');
    const header=element('header','set-dialog-header');
    const label=element('h3','',heading);
    const close=button(labels.cancel,()=>modal.close());
    label.id='ai-workspace-dialog-title';
    modal.setAttribute('aria-labelledby',label.id);
    header.append(label,close);
    const form=element('form','set-profile-form');
    const issue=element('p','ai-workspace-status');
    issue.setAttribute('role','status');
    const foot=element('footer','ai-workspace-form-actions');
    const submit=button(submitLabel,null,{primary:true});
    submit.type='submit';
    foot.append(submit);
    form.append(...fields,issue,foot);
    form.onsubmit=async event=>{
      event.preventDefault();
      submit.disabled=true;
      issue.textContent='';
      try {
        if(await onSubmit(foot))modal.close();
      } catch(error) {
        if(!signal.aborted)issue.textContent=errorMessage(error);
      } finally {submit.disabled=false;}
    };
    modal.onclose=()=>{modal.remove();if(dialog===modal)dialog=null;};
    modal.append(header,form);
    panel.append(modal);
    dialog=modal;
    if(matchMedia('(pointer:fine)').matches)form.querySelector('input:not([type=file],[type=checkbox]),textarea')?.setAttribute('autofocus','');
    modal.showModal();
    afterOpen?.(submit,issue);
  }

  function confirmRemove(title,data) {
    formDialog(labels.remove,[element('p','',t('移除「'+title+'」？','Remove “'+title+'”?'))],
      ()=>change(data),{submitLabel:labels.remove});
  }

  function showAgents() {
    controls.append(button(labels.refresh,()=>void load(),{symbol:'loader'}));
    const rows=element('div','ai-workspace-rows');
    for(const agent of store.agents) {
      const open=button(labels.openChat,()=>startChat({agent:agent.id,label:agent.name}));
      open.disabled=!agent.available;
      const summary=agent.id==='pi'
        ? t('使用已连接的模型、附件和数据工具。','Use configured models, attachments, and data tools.')
        : ((language==='en'&&agent.detailEn)||agent.detail||'ACP');
      const state=agent.id==='pi'?t('内置','Built in'):agent.available?t('已发现','Detected'):t('未安装或不可用','Unavailable');
      card(rows,agent.name,summary,badge(state,agent.available),[open]);
    }
    content.append(rows);
  }

  function editAssistant(item={}) {
    const name=textField(nameOf(item)??'',{required:true,maxLength:60});
    const description=textField(introOf(item),{maxLength:240});
    const rules=textField(item.rules,{multiline:true,required:true,maxLength:4000});
    const skills=store.skills.map(skill=>({id:skill.id,...checkField(nameOf(skill),item.skills?.includes(skill.id))}));
    const skillSet=element('fieldset','ai-workspace-skills');
    skillSet.append(element('legend','',t('附加技能','Skills')),...skills.map(skill=>skill.node));
    formDialog(item.id?labels.edit:t('新建助手','New assistant'),[
      field(labels.name,name),field(labels.description,description),
      field(t('助手指令','Instructions'),rules),skillSet,
    ],()=>change({action:'save-assistant',item:{
      id:item.id,...localizedFields(item,name.value,description.value),rules:rules.value,
      skills:skills.filter(skill=>skill.input.checked).map(skill=>skill.id),
    }}));
  }

  function showAssistants() {
    controls.append(button(t('新建助手','New assistant'),()=>editAssistant(),{primary:true,symbol:'plus'}));
    const rows=element('div','ai-workspace-rows');
    for(const item of store.assistants) {
      const actions=[
        button(labels.openChat,()=>startChat({assistant:item.id,label:nameOf(item)})),
        button(labels.edit,()=>editAssistant(item)),
      ];
      if(!item.builtIn)actions.push(button(labels.remove,()=>confirmRemove(nameOf(item),{action:'delete-assistant',id:item.id})));
      const symbol={general:'user',writer:'document',meeting:'users',data:'chip',research:'folder'}[item.id];
      card(rows,nameOf(item),introOf(item),null,actions,symbol);
    }
    content.append(rows);
  }

  function editSkill(item={}) {
    const name=textField(nameOf(item)??'',{required:true,maxLength:60});
    const description=textField(introOf(item),{maxLength:240});
    const instructions=textField(item.instructions,{multiline:true,required:true,maxLength:6000});
    const enabled=checkField(labels.enabled,item.enabled!==false);
    const file=element('input');
    file.type='file';
    file.accept='.md,.markdown,.txt';
    file.onchange=async()=>{
      const source=file.files[0];
      if(!source)return;
      if(source.size>64*1024){notify(t('技能文件过大。','The skill file is too large.'));return;}
      try{
        const text=await source.text();
        if(text.length>instructions.maxLength){
          notify(t('技能指令最多可导入 6000 个字符。','Skill instructions can contain up to 6,000 characters.'));
          return;
        }
        instructions.value=text;
        name.value||=source.name.replace(/\.[^.]+$/,'');
      }catch{notify(t('无法读取技能文件。','Could not read the skill file.'));}
    };
    formDialog(item.id?labels.edit:t('添加技能','Add skill'),[
      field(labels.name,name),field(labels.description,description),field(t('导入 Markdown','Import Markdown'),file),
      field(t('技能指令','Skill instructions'),instructions),enabled.node,
    ],()=>change({action:'save-skill',item:{id:item.id,...localizedFields(item,name.value,description.value),
      instructions:instructions.value,enabled:enabled.input.checked}}));
  }

  function editConnector(item={}) {
    const name=textField(item.name,{required:true,maxLength:60});
    const url=textField(item.url,{type:'url',required:true,maxLength:512});
    url.placeholder='https://example.com/mcp';
    const enabled=checkField(labels.enabled,item.enabled!==false);
    formDialog(item.id?labels.edit:t('添加 MCP 连接','Add MCP connection'),[
      field(labels.name,name),field(t('Streamable HTTP 地址','Streamable HTTP URL'),url),enabled.node,
    ],()=>change({action:'save-connector',item:{id:item.id,name:name.value,url:url.value,enabled:enabled.input.checked}}));
  }

  function openTool(connector,tool) {
    const properties=tool.inputSchema?.properties;
    const schema=properties&&Object.keys(properties).length
      ? Object.fromEntries(Object.entries(properties).map(([key,value])=>[key,value?.default??(value?.type==='boolean'?false:['number','integer'].includes(value?.type)?0:'')]))
      : {};
    const input=textField(JSON.stringify(schema,null,2),{multiline:true,required:true,maxLength:8192});
    const result=element('pre','ai-workspace-result');
    result.hidden=true;
    formDialog(tool.name,[element('p','',tool.description),field(t('发送给 '+connector.name+' 的 JSON 参数','JSON arguments sent to '+connector.name),input),result],async foot=>{
      let args;
      try{args=JSON.parse(input.value);}catch{throw Error(t('请输入有效的 JSON。','Enter valid JSON.'));}
      if(!args||Array.isArray(args)||typeof args!=='object')throw Error(t('参数必须是 JSON 对象。','Arguments must be a JSON object.'));
      const {result:payload}=await request(api,{action:'call-tool',id:connector.id,tool:tool.name,arguments:args});
      result.textContent=JSON.stringify(payload,null,2);
      result.hidden=false;
      foot.querySelector('.ai-workspace-use-result')?.remove();
      const handoff=button(t('用结果开启对话','Discuss result'),()=>{
        dialog.close();
        askAboutResult(t('请解读这份工具结果：\n','Explain this tool result:\n')+result.textContent.slice(0,7000));
      });
      handoff.classList.add('ai-workspace-use-result');
      foot.prepend(handoff);
      return false;
    },{submitLabel:t('调用工具','Run tool')});
  }

  function showExtensions() {
    const skills=createSection(content,t('技能','Skills'),button(t('添加技能','Add skill'),()=>editSkill(),{primary:true,symbol:'plus'}));
    for(const item of store.skills) {
      const actions=[button(item.enabled?t('停用','Disable'):t('启用','Enable'),
        event=>void change({action:'save-skill',item:{...item,enabled:!item.enabled}},event.currentTarget)),
        button(labels.edit,()=>editSkill(item))];
      if(!item.builtIn)actions.push(button(labels.remove,()=>confirmRemove(nameOf(item),{action:'delete-skill',id:item.id})));
      card(skills,nameOf(item),introOf(item),badge(item.enabled?labels.enabled:t('已停用','Disabled'),item.enabled),actions,'document');
    }
    const connections=createSection(content,t('MCP 连接','MCP connections'),button(t('添加连接','Add connection'),()=>editConnector(),{primary:true,symbol:'plus'}));
    if(!store.connectors.length)connections.append(empty(t('尚无连接。可添加 Streamable HTTP 服务。','No connections. Add a Streamable HTTP server.')));
    for(const item of store.connectors) {
      const state=!item.enabled?t('已停用','Disabled'):item.status==='connected'?t('已连接','Connected'):
        item.status==='error'?t('连接失败','Connection failed'):t('待测试','Untested');
      const test=button(t('测试连接','Test connection'),event=>void change({action:'test-connector',id:item.id},event.currentTarget));
      const details=element('details','ai-workspace-details');
      details.dataset.id=item.id;
      details.append(element('summary','',t('工具','Tools')+' ('+(item.tools?.length??0)+')'));
      if(item.error)details.append(element('p','',item.error));
      for(const tool of item.tools??[]) {
        const row=element('div','ai-workspace-tool');
        row.append(element('span','',tool.name));
        if(item.enabled&&tool.readOnly)row.append(button(t('调用','Run'),()=>openTool(item,tool)));
        row.title=tool.description??'';
        details.append(row);
      }
      if(item.status==='error')details.open=true;
      card(connections,item.name,item.url,badge(state,item.enabled&&item.status==='connected'),[
        test,button(labels.edit,()=>editConnector(item)),button(labels.remove,()=>confirmRemove(item.name,{action:'delete-connector',id:item.id})),
      ],'link',item.tools?.length||item.error?details:null);
    }
  }

  function editTask(item={}) {
    const name=textField(item.name,{required:true,maxLength:80});
    const prompt=textField(item.prompt,{multiline:true,required:true,maxLength:8000});
    const frequency=selectField([['daily',t('每天','Daily')],['weekly',t('每周','Weekly')]],item.frequency??'daily');
    const time=textField(item.time??'09:00',{required:true,type:'time'});
    const timezone=textField(item.timezone??zone,{required:true,maxLength:100});
    const weekday=selectField(weekdays.map((day,index)=>[String(index),day]),String(item.weekday??0));
    const dayField=field(t('星期','Day'),weekday);
    const assistant=selectField([['',t('通用','General')],...(profiles?.assistants??[]).map(a=>[a.id,nameOf(a)])],item.assistant_id??'');
    if(item.assistant_id&&assistant.value!==item.assistant_id)assistant.value='';
    const model=element('select');
    model.required=true;
    model.disabled=true;
    model.append(new Option(labels.loading,''));
    const consent=checkField('',item.consent);
    const consentText=consent.node.lastChild;
    const updateConsent=()=>{
      const provider=remoteModelProvider(model.value);
      consent.input.required=Boolean(provider);
      consent.node.hidden=!provider;
      consentText.textContent=t('允许任务按计划把提示词和助手指令发给 '+provider+'。','Allow this task to send the prompt and assistant instructions to '+provider+' on schedule.');
    };
    const enabled=checkField(t('按计划运行','Run on schedule'),item.enabled??true);
    const updateDay=()=>{dayField.hidden=frequency.value!=='weekly';};
    frequency.onchange=updateDay;
    model.onchange=()=>{consent.input.checked=false;updateConsent();};
    updateDay();
    updateConsent();
    formDialog(item.id?labels.edit:t('新建任务','New task'),[
      field(labels.name,name),field(t('提示词','Prompt'),prompt),field(t('助手','Assistant'),assistant),
      field(t('模型','Model'),model),consent.node,
      field(t('频率','Frequency'),frequency),dayField,field(t('时间','Time'),time),
      field(t('时区','Time zone'),timezone),enabled.node,
    ],()=>change({action:'save',task:{id:item.id,name:name.value,prompt:prompt.value,assistant_id:assistant.value,
      model:model.value,consent:consent.input.checked,language:item.language??language,
      frequency:frequency.value,time:time.value,timezone:timezone.value,weekday:Number(weekday.value),enabled:enabled.input.checked}}),{
      async afterOpen(submit,issue) {
        submit.disabled=true;
        try{
          const catalog=await request('/api/analysis/models');
          rememberModelProviders(catalog);
          const choices=catalog.models??[];
          if(!choices.length)throw Error(t('请先配置一个可用模型。','Configure an available model first.'));
          showTextModels(model,choices,choices.includes(item.model)?item.model:undefined);
          model.disabled=false;
          submit.disabled=false;
          updateConsent();
        }catch(error){if(!signal.aborted)issue.textContent=errorMessage(error);}
      },
    });
  }

  function taskRuns(item) {
    if(!item.history?.length)return null;
    const details=element('details','ai-workspace-details');
    details.dataset.id=item.id;
    details.append(element('summary','',t('运行记录','Run history')+' ('+item.history.length+')'));
    for(const run of item.history) {
      const entry=element('div','ai-workspace-run');
      const when=taskTime(run.finished_at??run.started_at,item.timezone);
      entry.append(element('strong','',when+' · '+(statusNames[run.status]??run.status)));
      if(run.model)entry.append(element('small','',textModelLabel(run.model)+
        (run.usage?.totalTokens?' · '+run.usage.totalTokens+' tokens':'')));
      if(run.text)entry.append(element('pre','',run.text));
      else if(run.error)entry.append(element('p','',errorMessage(Error(run.error))));
      details.append(entry);
    }
    return details;
  }

  function showTasks() {
    controls.append(button(t('新建任务','New task'),()=>editTask(),{primary:true,symbol:'plus'}));
    const rows=element('div','ai-workspace-rows');
    if(!store.tasks.length)rows.append(empty(t('还没有任务。试试给常用提示词设个时间。','No schedules yet. Set a time for a prompt you use regularly.')));
    for(const item of store.tasks) {
      const scheduled=item.frequency==='weekly'?weekdays[item.weekday]:t('每天','Daily');
      const next=item.next_run?t('下次 ','Next ')+taskTime(item.next_run,item.timezone):'';
      const state=statusNames[item.status]??(item.enabled?t('已启用','Active'):t('已暂停','Paused'));
      const run=button(t('立即运行','Run now'),event=>void change({action:'run',id:item.id},event.currentTarget));
      const edit=button(labels.edit,()=>editTask(item));
      const remove=button(labels.remove,()=>confirmRemove(item.name,{action:'delete',id:item.id}));
      run.disabled=edit.disabled=remove.disabled=item.status!=='idle';
      card(rows,item.name,[scheduled+' '+item.time,item.timezone,next].filter(Boolean).join(' · '),
        badge(state,item.enabled),[run,button(item.enabled?t('暂停','Pause'):t('恢复','Resume'),
          event=>void change({action:item.enabled?'pause':'resume',id:item.id},event.currentTarget)),edit,remove],'clock',taskRuns(item));
    }
    content.append(rows);
  }

  if(view==='ai-tasks') {
    request('/api/ai/workspace').then(value=>{profiles=value;}).catch(()=>{});
    timer=setInterval(()=>{if(!dialog?.open)void load({quiet:true});},2500);
  }
  void load();
  return ()=>{controller.abort();clearInterval(timer);dialog?.close();};
}
