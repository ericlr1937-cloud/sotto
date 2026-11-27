import { icon } from '../icons.js';
import { t } from './locale.js';
import { remoteModelErrors } from './text-models.js';

const endpoint='/api/model-profiles';
const openaiEndpoint='/api/openai-models';
const chatProtocol='chat-completions';
const openaiUrl='https://api.openai.com/v1';
const deepseekHost='api.deepseek.com';
const maxModels=32;
const presets=[
  {id:'deepseek',name:'DeepSeek',api:'Chat Completions',protocol:chatProtocol,url:`https://${deepseekHost}`},
  {id:'anthropic',name:'Anthropic',api:'Messages',protocol:'anthropic-messages',url:'https://api.anthropic.com/v1'},
  {id:'gemini',name:'Gemini',api:'GenerateContent',protocol:'gemini-generate-content',url:'https://generativelanguage.googleapis.com/v1beta'},
];
const compatible={api:'Chat Completions',protocol:chatProtocol};
const errorLabels={
  ...remoteModelErrors,
  profile_local_required:t('请在 Mac 的本机工作台管理模型连接。','Manage model connections on the Mac.'),
  profile_invalid_url:t('请输入完整的 API 根地址。远程服务器需使用 HTTPS。','Enter the API base URL. Remote servers require HTTPS.'),
  profile_invalid_protocol:t('请选择支持的 API 协议。','Choose a supported API protocol.'),
  profile_invalid_name:t('请输入连接名称。','Enter a connection name.'),
  profile_invalid_key:t('请检查密钥格式。','Check the key format.'),
  profile_invalid_model:t('请检查模型 ID。','Check the model ID.'),
  profile_invalid_models:t('请选择或手动添加 1 至 32 个模型。','Select or add 1 to 32 models.'),
  profile_not_found:t('这条连接已被移除，请重新打开 AI 配置。','This connection was removed. Reopen AI configuration.'),
  profile_limit:t('最多可保存八条模型连接。','You can save up to eight model connections.'),
  profile_storage_unavailable:t('暂时无法读取或保存本机配置。','Couldn’t read or save the connection on this Mac.'),
  bridge_access_denied:t('服务拒绝访问，请检查 API 密钥和权限。','The service denied access. Check the API key and its permissions.'),
  bridge_discovery_unavailable:t('这个地址没有提供模型列表。确认地址后，可手动填写模型 ID。','This address does not list models. Check the URL, then enter model IDs manually.'),
  bridge_model_unavailable:t('服务无法调用该模型，请核对模型 ID 和权限。','The service could not use this model. Check its ID and permissions.'),
  openai_invalid_model:t('请输入 OpenAI 的模型 ID，例如 gpt-6.2-sol。','Enter an OpenAI model ID, such as gpt-6.2-sol.'),
  openai_model_limit:t('已达到手动添加模型的上限。','You’ve reached the limit for manually added models.'),
};

const modelActions={
  add:t('添加模型','Add model'),remove:t('移除连接','Remove connection'),edit:t('编辑连接','Edit connection'),
  test:t('测试','Test'),delete:t('移除模型','Remove model'),
};
const providerOptions=[['openai','OpenAI'],...presets.map(({id,name})=>[id,name]),['custom',t('自定义兼容服务','Custom compatible service')]];

function actionIcon(type) {
  if(type==='edit')return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><path d="M4 16v4h4l11-11-4-4L4 16Zm9-9 4 4"/></svg>';
  if(type==='remove')return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M5 12h14"/></svg>';
  if(type==='delete')return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16m-13 0 1 14h8l1-14M9 6V4h6v2m-4 3v8m2-8v8"/></svg>';
  return icon(type==='test'?'wave':'plus',15);
}

function providerPicker(value,disabledProviders) {
  return `<label class="set-profile-platform"><span>${t('模型平台','Model platform')}</span><span class="set-profile-select"><select name="provider">${providerOptions.map(([id,name])=>
    `<option value="${id}" ${id===value?'selected':''} ${disabledProviders?.has(id)?'disabled':''}>${name}</option>`).join('')}</select></span></label>`;
}

function dialogHeader(id,title) {
  return `<header class="set-dialog-header"><h3 id="${id}">${title}</h3><button type="button" class="set-profile-icon" data-dialog-close aria-label="${t('关闭','Close')}">${icon('x',17)}</button></header>`;
}

export function modelProfilesSection() {
  return `<section class="set-section set-profiles" aria-labelledby="set-profiles-title">
    <header class="set-profile-heading"><h1 id="set-profiles-title" tabindex="-1">${t('AI 配置','AI configuration')}</h1>
      <div class="set-profile-tools"><button type="button" class="set-clear-health" data-clear-health disabled>${t('清除状态','Clear status')}</button>
        <button type="button" class="set-profile-primary" data-model-add aria-haspopup="dialog" disabled>${icon('plus',15)}${t('添加模型','Add model')}</button></div>
      <p class="set-profile-notice">${t('支持官方模型和自定义 Chat Completions 服务。添加后，可同步服务提供的模型，也可手动输入模型 ID。','Connect to an official provider or a custom Chat Completions service. Sync its model list or enter a model ID manually.')}</p>
    </header>
    <p class="set-profile-status set-custom-status" role="status"></p>
    <div class="set-provider-list">
      <article class="set-provider set-openai" aria-label="OpenAI" hidden>
        <details class="set-provider-details set-openai-catalog"><summary>${icon('chevron-right',14)}<span>OpenAI</span><small></small></summary>
          <div class="set-provider-body"><div class="set-profile-tools"><input type="search" class="set-openai-filter" aria-label="${t('搜索 OpenAI 模型','Search OpenAI models')}" placeholder="${t('搜索模型 ID','Search model IDs')}"><button type="button" data-openai-discover>${t('同步模型','Sync models')}</button></div>
          <div class="set-openai-models"></div><form class="set-openai-form"><input name="model" aria-label="${t('OpenAI 模型 ID','OpenAI model ID')}" placeholder="${t('模型 ID，例如 gpt-6.2-sol','Model ID, e.g. gpt-6.2-sol')}" maxlength="150" autocapitalize="none" spellcheck="false" required>
            <button type="submit">${t('确定并启用','Confirm and enable')}</button></form><p class="set-profile-status set-openai-status" role="status"></p></div>
        </details>
        <div class="set-provider-actions"><button type="button" class="set-profile-icon" data-openai-add aria-label="${modelActions.add} · OpenAI" title="${modelActions.add}">${actionIcon('add')}</button>
          <button type="button" class="set-profile-icon" data-openai-key aria-haspopup="dialog" aria-label="${modelActions.edit} · OpenAI" title="${modelActions.edit}">${actionIcon('edit')}</button></div>
      </article>
      <article class="set-provider set-ollama" aria-label="Ollama" hidden><details class="set-provider-details"><summary>${icon('chevron-right',14)}<span>Ollama</span><small></small></summary><div class="set-provider-body"></div></details></article>
      <div class="set-profile-list"></div>
    </div>
    <div class="set-profile-empty" hidden>${icon('info',42)}<h3>${t('还未配置模型','No models configured')}</h3><p>${t('选择「添加模型」来连接服务商。','Choose Add model to connect a provider.')}</p></div>
    <dialog class="set-profile-dialog" id="set-profile-dialog" aria-labelledby="set-profile-dialog-title"><div id="set-custom-editor"></div></dialog>
    <dialog class="set-profile-dialog" id="set-openai-dialog" aria-labelledby="set-openai-dialog-title">
      ${dialogHeader('set-openai-dialog-title',modelActions.edit)}
      <form id="set-openai-key-form" class="set-profile-form"><div data-openai-provider-picker></div>
        <div class="set-profile-url-field"><span>${t('API 根地址','API base URL')}</span><span class="set-profile-readonly">${openaiUrl}</span><span class="set-profile-protocol">${t('API 协议','API protocol')} · Responses</span></div>
        <label><span>${t('OpenAI API 密钥','OpenAI API key')}</span><input name="key" type="password" maxlength="2048" autocomplete="new-password" spellcheck="false" required></label>
        <p class="set-profile-status set-openai-key-result" role="status"></p>
        <div class="set-profile-actions"><button type="button" data-openai-key-cancel>${t('取消','Cancel')}</button><button type="submit" class="set-profile-primary">${t('确定并验证','Confirm and verify')}</button></div>
      </form>
    </dialog>
    <dialog class="set-profile-dialog" id="set-openai-toggle" aria-labelledby="set-openai-toggle-title">
      ${dialogHeader('set-openai-toggle-title',t('确认模型更改','Confirm model change'))}
      <form class="set-profile-form" method="dialog">
        <p data-openai-toggle-description></p>
        <div class="set-profile-actions"><button type="button" data-toggle-cancel autofocus>${t('取消','Cancel')}</button><button type="submit" class="set-profile-primary">${t('确定','Confirm')}</button></div>
      </form>
    </dialog>
  </section>`;
}

function loadStyle() {
  if(document.querySelector('link[data-model-profiles]'))return;
  const link=document.createElement('link');
  link.rel='stylesheet';
  link.href=new URL('./model-profiles.css',import.meta.url);
  link.dataset.modelProfiles='';
  document.head.append(link);
}

function formMarkup(profile,preset,provider,unavailable,modelsOnly) {
  const nameField=preset?'<input name="name" type="hidden">':
    `<label><span>${t('连接名称','Connection name')}</span><input name="name" maxlength="60" placeholder="Open WebUI" required></label>`;
  const urlLabel=t('API 根地址','API base URL');
  const protocolLabel=`<span class="set-profile-protocol">${t('API 协议','API protocol')} · ${(preset??compatible).api}</span>`;
  const urlField=preset?
    `<div class="set-profile-url-field"><span>${urlLabel}</span><span class="set-profile-readonly" data-fixed-url></span><input name="url" type="hidden">${protocolLabel}</div>`:
    `<label class="set-profile-url-field"><span>${urlLabel}</span><input name="url" type="url" maxlength="500" placeholder="http://127.0.0.1:8080/api/v1" spellcheck="false" required>${protocolLabel}</label>`;
  const keyHint=profile?.hasKey?t('已保存，留空沿用','Leave blank to keep key'):
    preset?'':t('服务无需鉴权时可留空','Leave blank if the service needs no authentication');
  return `${dialogHeader('set-profile-dialog-title',profile&&!modelsOnly&&!provider?modelActions.edit:modelActions.add)}
  <form class="set-profile-form">
    ${provider?providerPicker(provider,unavailable):''}
    <div class="set-profile-fields" ${modelsOnly?'hidden':''}>${nameField}
      ${urlField}
      <label><span>${t('API 密钥','API key')}</span><input name="key" type="password" maxlength="2048" autocomplete="new-password" spellcheck="false" placeholder="${keyHint}" ${preset&&!profile?.hasKey?'required':''}></label>
    </div>
    ${profile?.hasKey&&!preset&&!modelsOnly?`<label class="set-profile-forget"><input name="forget" type="checkbox">${t('清除已保存的密钥','Clear saved key')}</label>`:''}
    <div class="set-profile-models">
      <div class="set-profile-model-heading"><h4>${t('已选模型','Selected models')}</h4><small data-model-count></small></div>
      <div class="set-selected-models"></div>
      <div class="set-profile-tools set-manual-model"><input name="model" aria-label="${t('手动输入模型 ID','Enter a model ID manually')}" placeholder="${t('模型 ID','Model ID')}" maxlength="240" spellcheck="false" autocapitalize="none">
        <button type="button" data-model-manual>${t('添加','Add')}</button><button type="button" data-model-check-manual>${t('测试','Test')}</button></div>
    </div>
    <div class="set-profile-candidates">
      <div class="set-profile-model-heading"><h4>${t('候选模型','Available models')}</h4><button type="button" data-model-test>${t('同步可用模型','Sync available models')}</button></div>
      <div class="set-candidate-browser" hidden><input type="search" name="filter" aria-label="${t('搜索候选模型','Search available models')}" placeholder="${t('搜索模型 ID','Search model IDs')}"><div class="set-candidate-models"></div></div>
    </div>
    <p class="set-profile-status set-editor-status" role="status"></p>
    <div class="set-profile-actions">
      ${profile&&!modelsOnly&&!provider?`<button type="button" class="set-profile-remove" data-model-remove>${t('移除连接','Remove connection')}</button>`:''}
      <button type="button" data-model-cancel>${t('取消','Cancel')}</button>
      <button type="submit" class="set-profile-primary">${t('确定保存','Confirm and save')}</button>
    </div>
  </form>`;
}

export function mountModelProfiles(container,{signal,onChange}) {
  loadStyle();
  const add=container.querySelector('[data-model-add]');
  const clear=container.querySelector('[data-clear-health]');
  const empty=container.querySelector('.set-profile-empty');
  const list=container.querySelector('.set-profile-list');
  const dialog=container.querySelector('#set-profile-dialog');
  const customEditor=container.querySelector('#set-custom-editor');
  const customStatus=container.querySelector('.set-custom-status');
  const ollama=container.querySelector('.set-ollama');
  const openai=container.querySelector('.set-openai');
  const openaiCatalog=openai.querySelector('.set-openai-catalog');
  const openaiFilter=openai.querySelector('.set-openai-filter');
  const openaiModels=openai.querySelector('.set-openai-models');
  const openaiForm=openai.querySelector('.set-openai-form');
  const openaiStatus=openai.querySelector('.set-openai-status');
  const openaiKeyEdit=openai.querySelector('[data-openai-key]');
  const openaiDialog=container.querySelector('#set-openai-dialog');
  const openaiKeyStatus=openaiDialog.querySelector('.set-openai-key-result');
  const openaiPicker=openaiDialog.querySelector('[data-openai-provider-picker]');
  const openaiKeyForm=openaiDialog.querySelector('#set-openai-key-form');
  const openaiKey=openaiKeyForm.elements.namedItem('key');
  const openaiDiscover=openai.querySelector('[data-openai-discover]');
  const toggleDialog=container.querySelector('#set-openai-toggle');
  const health=new Map();
  let openaiData, savedProfiles, closeProfile, openaiOrigin, openaiBusy=false, profileBusy=false;

  function updateAvailability() {
    add.disabled=!openaiData&&!savedProfiles;
    empty.hidden=!openai.hidden||!ollama.hidden||list.childElementCount>0||add.disabled;
  }

  function unavailableProviders() {
    if(!savedProfiles)return new Set(providerOptions.map(([id])=>id).filter(id=>id!=='openai'));
    return openaiData?new Set():new Set(['openai']);
  }

  async function request(body,path=endpoint) {
    const response=await fetch(path,body?{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,
    }:{signal});
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw new Error(Object.hasOwn(errorLabels,data?.error)?errorLabels[data.error]:
      t('模型连接操作未完成，请重试。','Couldn’t update model connections. Try again.'));
    return data;
  }

  function announce(status,message='',error=false) {
    status.textContent=message;
    status.classList.toggle('is-error',error);
  }

  function failure(status,error) {
    if(!signal.aborted)announce(status,error instanceof TypeError?
      t('无法连接工作台服务。','Couldn’t reach the workspace service.'):error.message,true);
  }

  function closeOpenAIKey(restore=true) {
    openaiDialog.close();
    openaiKeyForm.reset();
    if(restore)(openaiOrigin?.isConnected?openaiOrigin:add).focus();
  }

  function editOpenAI(origin,provider) {
    openaiOrigin=origin;
    openaiDialog.querySelector('h3').textContent=provider?modelActions.add:modelActions.edit;
    openaiPicker.innerHTML=provider?providerPicker('openai',unavailableProviders()):'';
    const selector=openaiPicker.querySelector('select');
    if(selector)selector.onchange=()=>{const next=selector.value;closeOpenAIKey(false);addProvider(next);};
    announce(openaiKeyStatus);
    openaiDialog.showModal();
    (selector??openaiKey).focus();
  }

  function renderOpenAI(data) {
    openaiData=data;
    openai.hidden=!data.configured;
    renderOpenAIModels();
    updateAvailability();
  }

  function renderOpenAIModels() {
    const {defaultModel,models=[],disabledModels=[]}=openaiData;
    const enabled=new Set([defaultModel,...models].filter(Boolean));
    const visible=[...new Set([...enabled,...disabledModels])];
    const filter=openaiFilter.value.trim().toLowerCase();
    const matches=visible.filter(model=>model.toLowerCase().includes(filter));
    setConnectionStatus(openaiCatalog.querySelector('summary small'),enabled.size,openaiData.configured);
    openaiModels.replaceChildren(...matches.map(model=>{
      const row=document.createElement('div');
      const name=document.createElement('span');
      row.className='set-openai-model';
      name.textContent=model;
      const indicator=healthIndicator(health.get(`openai/${model}`));
      if(indicator)row.append(indicator);
      row.append(name);
      if(enabled.has(model))row.append(modelAction(modelActions.test,model,button=>void manageOpenAI({action:'test',model},button),'test'));
      if(model!==defaultModel){
        const isEnabled=enabled.has(model);
        const toggle=modelAction(isEnabled?t('停用','Disable'):t('启用','Enable'),model,button=>{
          confirmModelToggle(model,isEnabled,button);
        });
        toggle.className='set-model-switch';
        toggle.setAttribute('role','switch');
        toggle.setAttribute('aria-checked',String(isEnabled));
        toggle.setAttribute('aria-haspopup','dialog');
        row.insertBefore(toggle,name.nextSibling);
      }
      return row;
    }));
    if(!matches.length){
      const empty=document.createElement('p');
      empty.className='set-profile-status';
      empty.textContent=filter?t('没有匹配的模型','No matching models'):t('可以同步账户模型或填写模型 ID','Sync account models or enter a model ID');
      openaiModels.append(empty);
    }
  }

  function confirmModelToggle(model,isEnabled,origin) {
    if(openaiBusy||toggleDialog.open)return;
    const close=()=>{toggleDialog.close();origin.focus();};
    toggleDialog.querySelector('[data-openai-toggle-description]').textContent=isEnabled?
      t('确定停用 '+model+'？','Disable '+model+'?'):
      t('启用 '+model+' 前会向 OpenAI 发送一条测试请求。','Sotto will send one test request to OpenAI before enabling '+model+'.');
    toggleDialog.querySelector('[data-dialog-close]').onclick=close;
    toggleDialog.querySelector('[data-toggle-cancel]').onclick=close;
    toggleDialog.oncancel=event=>{event.preventDefault();close();};
    toggleDialog.querySelector('form').onsubmit=event=>{
      event.preventDefault();
      close();
      void manageOpenAI({action:isEnabled?'remove':'add',model},origin);
    };
    toggleDialog.showModal();
  }

  async function manageOpenAI(body,origin) {
    const {action}=body;
    if(openaiBusy)return;
    openaiBusy=true;
    const busy={
      remove:t('正在停用…','Disabling…'),
      discover:t('正在同步账户模型…','Syncing account models…'),
      'save-key':t('正在验证密钥…','Verifying the API key…'),
    };
    const controls=[...openai.querySelectorAll('input,button'),...openaiDialog.querySelectorAll('input,button,select')].filter(control=>!control.disabled);
    for(const control of controls)control.disabled=true;
    const status=action==='save-key'?openaiKeyStatus:openaiStatus;
    announce(status,busy[action]??t('正在发送一条测试请求…','Sending a test request…'));
    try{
      const data=await request(body,openaiEndpoint);
      if(signal.aborted)return;
      if(action!=='test'){
        renderOpenAI(data);
        if(action==='add')openaiForm.reset();
        if(action==='save-key'){
          closeOpenAIKey(false);
          openaiCatalog.open=true;
        }
        onChange();
      }
      const messages={
        add:t('测试成功，已启用模型。','Test passed. Model enabled.'),
        remove:t('已停用模型。','Model disabled.'),
        discover:t('已同步账户可选模型。','Account models synced.'),
        'save-key':t('密钥已验证并保存，模型列表已更新。','API key verified and saved. Models updated.'),
        test:t('测试成功，OpenAI 已返回回复。','Test passed. OpenAI returned a response.'),
      };
      if(action==='test'){
        recordHealth(`openai/${body.model}`,true);
        renderOpenAIModels();
      }
      announce(openaiStatus,messages[action]);
    }catch(error){
      if(action==='test'&&!signal.aborted){recordHealth(`openai/${body.model}`,false);renderOpenAIModels();}
      failure(status,error);
    }finally{
      openaiBusy=false;
      if(!signal.aborted){
        for(const control of controls)control.disabled=false;
        if(document.activeElement===document.body){
          const fallback=openaiCatalog.open?openaiFilter:openaiKeyEdit;
          (origin.isConnected&&!origin.closest('[hidden]')?origin:fallback).focus();
        }
      }
    }
  }

  openaiKeyEdit.onclick=()=>editOpenAI(openaiKeyEdit);
  openai.querySelector('[data-openai-add]').onclick=()=>{
    openaiCatalog.open=true;
    openaiForm.elements.namedItem('model').focus();
  };
  openaiDialog.querySelector('[data-dialog-close]').onclick=()=>closeOpenAIKey();
  openaiKeyForm.querySelector('[data-openai-key-cancel]').onclick=()=>closeOpenAIKey();
  openaiDialog.oncancel=event=>{event.preventDefault();if(!openaiBusy)closeOpenAIKey();};
  openaiKeyForm.onsubmit=event=>{
    event.preventDefault();
    void manageOpenAI({action:'save-key',key:openaiKey.value.trim()},openaiKey);
  };
  openaiDiscover.onclick=()=>void manageOpenAI({action:'discover'},openaiDiscover);
  openaiFilter.oninput=renderOpenAIModels;
  openaiForm.onsubmit=event=>{
    event.preventDefault();
    const input=openaiForm.elements.namedItem('model');
    void manageOpenAI({action:'add',model:input.value.trim()},input);
  };

  function recordHealth(id,value) {
    health.set(id,value);
    clear.disabled=false;
  }

  clear.onclick=()=>{
    health.clear();
    clear.disabled=true;
    if(openaiData)renderOpenAIModels();
    if(savedProfiles)renderProfiles(savedProfiles);
    announce(openaiStatus);
    announce(customStatus,t('已清除测试状态。','Test status cleared.'));
  };

  function savedValues(profile,action) {
    return {action,id:profile.id,name:profile.name,url:profile.url,protocol:profile.protocol??chatProtocol,models:profile.models};
  }

  async function manageSavedProfile(body,origin) {
    if(profileBusy)return;
    profileBusy=true;
    const {action,id,model}=body;
    const controls=[add,...list.querySelectorAll('button')].filter(button=>!button.disabled);
    for(const button of controls)button.disabled=true;
    announce(customStatus,action==='check'?t(`正在测试 ${model}…`,`Testing ${model}…`):t('正在保存…','Saving…'));
    try{
      const data=await request(body);
      if(signal.aborted)return;
      if(action==='check'){
        recordHealth(`${id}/${model}`,true);
        renderProfiles(savedProfiles);
        announce(customStatus,t(`${model} 已返回测试回复。`,`${model} returned a test response.`));
      }else{
        renderProfiles(data.profiles);
        announce(customStatus,action==='remove'?t('已移除连接。','Connection removed.'):t('已移除模型。','Model removed.'));
        onChange();
      }
    }catch(error){
      if(action==='check'&&!signal.aborted){recordHealth(`${id}/${model}`,false);renderProfiles(savedProfiles);}
      failure(customStatus,error);
    }finally{
      profileBusy=false;
      if(!signal.aborted){
        for(const button of controls)button.disabled=false;
        if(document.activeElement===document.body)(origin.isConnected?origin:add).focus();
      }
    }
  }

  function renderProfiles(profiles,expand) {
    const expanded=new Set([...list.children].filter(row=>row.querySelector('details').open).map(row=>row.dataset.profileId));
    savedProfiles=profiles;
    list.replaceChildren(...profiles.map(profile=>{
      const row=document.createElement('article');
      const preset=profilePreset(profile);
      row.dataset.profileId=profile.id;
      row.dataset.provider=preset?.id??'custom';
      row.className='set-provider';
      row.setAttribute('aria-label',profile.name);
      row.innerHTML=`<details class="set-provider-details"><summary>${icon('chevron-right',14)}<span></span><small></small></summary><div class="set-provider-body"></div></details><div class="set-provider-actions"></div>`;
      row.querySelector('details').open=expanded.has(profile.id)||profile.id===expand;
      row.querySelector('summary span').textContent=profile.name;
      setConnectionStatus(row.querySelector('summary small'),profile.models.length,profile.hasKey);
      const actions=row.querySelector('.set-provider-actions');
      const edit=(origin,modelsOnly)=>openForm({profile,origin,preset,modelsOnly});
      actions.append(
        modelAction(modelActions.add,profile.name,button=>edit(button,true),'add'),
        modelAction(modelActions.remove,profile.name,button=>{
          if(confirm(t('移除这条模型连接及其密钥？','Remove this model connection and its key?'))){
            void manageSavedProfile({action:'remove',id:profile.id},button);
          }
        },'remove'),
        modelAction(modelActions.edit,profile.name,button=>edit(button),'edit'),
      );
      const items=row.querySelector('.set-provider-body');
      items.append(...profile.models.map(model=>{
        const item=displayModel(model,health.get(`${profile.id}/${model}`));
        const test=modelAction(modelActions.test,model,button=>void manageSavedProfile({...savedValues(profile,'check'),model},button),'test');
        const remove=modelAction(modelActions.delete,model,button=>{
          if(confirm(t(`移除模型 ${model}？`,`Remove model ${model}?`))){
            const models=profile.models.filter(id=>id!==model);
            void manageSavedProfile({...savedValues(profile,'save'),models},button);
          }
        },'delete');
        remove.disabled=profile.models.length===1;
        item.append(test,remove);
        return item;
      }));
      return row;
    }));
    updateAvailability();
  }

  function openForm({profile,origin,preset,provider,modelsOnly}) {
    if(closeProfile||profileBusy)return;
    customEditor.innerHTML=formMarkup(profile,preset,provider,unavailableProviders(),modelsOnly);
    const form=customEditor.querySelector('form');
    const {name,url,key,model,filter,forget}=form.elements;
    const editorStatus=form.querySelector('.set-editor-status');
    const selectedList=form.querySelector('.set-selected-models');
    const count=form.querySelector('[data-model-count]');
    const candidateBrowser=form.querySelector('.set-candidate-browser');
    const candidateList=form.querySelector('.set-candidate-models');
    const manualAdd=form.querySelector('[data-model-manual]');
    const sync=form.querySelector('[data-model-test]');
    const selected=new Set(profile?.models);
    let candidates=[];
    name.value=profile?.name??preset?.name??'';
    url.value=profile?.url??preset?.url??'';
    if(preset)form.querySelector('[data-fixed-url]').textContent=url.value;
    dialog.showModal();
    (form.elements.provider??(modelsOnly?model:preset?key:name)).focus();

    closeProfile=(restore=true)=>{
      dialog.close();
      customEditor.replaceChildren();
      const refreshedProfile=[...list.children].find(row=>row.dataset.profileId===profile?.id)?.querySelector('summary');
      if(restore)(origin.isConnected?origin:refreshedProfile??add).focus();
      closeProfile=null;
    };
    if(form.elements.provider)form.elements.provider.onchange=event=>{
      const next=event.target.value;
      closeProfile(false);
      addProvider(next);
    };
    customEditor.querySelector('[data-dialog-close]').onclick=()=>closeProfile();
    dialog.oncancel=event=>{event.preventDefault();if(!profileBusy)closeProfile();};

    function values(action) {
      return {action,id:profile?.id,name:name.value.trim(),url:url.value.trim(),protocol:preset?.protocol??chatProtocol,
        key:key.value.trim(),forgetKey:forget?.checked??false,models:[...selected]};
    }

    async function run(body,message,consume) {
      profileBusy=true;
      const focus=document.activeElement;
      const controls=[...form.elements,customEditor.querySelector('[data-dialog-close]')].filter(control=>!control.disabled);
      for(const control of controls)control.disabled=true;
      form.setAttribute('aria-busy','true');
      announce(editorStatus,message);
      try {
        const data=await request(body);
        if(!signal.aborted)consume(data);
      }catch(error){failure(editorStatus,error);}
      finally{
        profileBusy=false;
        for(const control of controls)control.disabled=false;
        form.removeAttribute('aria-busy');
        if(focus?.isConnected&&document.activeElement===document.body)focus.focus();
      }
    }

    function saved(data,removed) {
      const newProfile=data.profiles.find(item=>!savedProfiles.some(saved=>saved.id===item.id));
      renderProfiles(data.profiles,profile?.id??newProfile?.id);
      closeProfile();
      announce(customStatus,removed?t('已移除连接。','Connection removed.'):t('已保存连接，所选模型可在 Sotto AI 中使用。','Connection saved. Selected models are available in Sotto AI.'));
      onChange();
    }

    function check(id) {
      if(!id){announce(editorStatus,errorLabels.profile_invalid_model,true);model.focus();return;}
      if(!url.reportValidity()||!key.reportValidity())return;
      void run({...values('check'),model:id},t('正在测试 '+id+'…','Testing '+id+'…'),()=>{
        announce(editorStatus,t(id+' 已返回测试回复。',id+' returned a test response.'));
      });
    }

    function renderSelected() {
      count.textContent=`${selected.size} / ${maxModels}`;
      selectedList.replaceChildren(...[...selected].map(id=>{
        const row=document.createElement('div');
        const label=document.createElement('span');
        row.className='set-model-row';
        label.textContent=id;
        row.append(label,modelAction(modelActions.test,id,()=>check(id),'test'),modelAction(modelActions.delete,id,()=>{
          updateSelection(id,false);
          manualAdd.focus();
        },'delete'));
        return row;
      }));
      if(!selected.size)selectedList.append(emptyNote(t('从候选模型中选择，或手动添加。','Select an available model or add one manually.')));
    }

    function renderCandidates() {
      const query=filter.value.trim().toLowerCase();
      const matches=candidates.filter(id=>id.toLowerCase().includes(query));
      candidateList.replaceChildren(...matches.map(id=>{
        const label=document.createElement('label');
        const input=document.createElement('input');
        const name=document.createElement('span');
        label.className='set-candidate-row';
        input.type='checkbox';
        input.value=id;
        input.checked=selected.has(id);
        input.onchange=()=>{input.checked=updateSelection(id,input.checked);};
        name.textContent=id;
        label.append(input,name);
        return label;
      }));
      if(!matches.length)candidateList.append(emptyNote(query?t('没有匹配的模型。','No matching models.'):t('服务未返回候选模型。','The service returned no available models.')));
    }

    function updateSelection(id,include) {
      if(include&&!selected.has(id)&&selected.size>=maxModels){
        announce(editorStatus,errorLabels.profile_invalid_models,true);
        return false;
      }
      if(include)selected.add(id);
      else selected.delete(id);
      for(const input of candidateList.querySelectorAll('input')){
        if(input.value===id)input.checked=include;
      }
      announce(editorStatus);
      renderSelected();
      return include;
    }

    manualAdd.onclick=()=>{
      const id=model.value.trim();
      if(!id){announce(editorStatus,errorLabels.profile_invalid_model,true);model.focus();return;}
      if(updateSelection(id,true))model.value='';
      model.focus();
    };
    model.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();manualAdd.click();}
    };
    form.querySelector('[data-model-check-manual]').onclick=()=>check(model.value.trim());
    form.querySelector('[data-model-cancel]').onclick=()=>closeProfile();
    form.querySelector('[data-model-remove]')?.addEventListener('click',()=>{
      if(confirm(t('移除这条模型连接及其密钥？','Remove this model connection and its key?'))){
        void run({action:'remove',id:profile.id},t('正在移除…','Removing…'),data=>saved(data,true));
      }
    });
    form.onsubmit=event=>{
      event.preventDefault();
      if(!selected.size){announce(editorStatus,errorLabels.profile_invalid_models,true);model.focus();return;}
      void run(values('save'),t('正在保存…','Saving…'),data=>saved(data,false));
    };
    function clearDiscovery() {
      candidates=[];
      candidateBrowser.hidden=true;
      candidateList.replaceChildren();
      filter.value='';
      announce(editorStatus);
    }
    for(const input of [url,key,forget].filter(Boolean))input.addEventListener('input',clearDiscovery,{signal});
    filter.oninput=renderCandidates;
    sync.onclick=()=>{
      if(!url.reportValidity()||!key.reportValidity())return;
      void run(values('test'),t('正在读取模型…','Discovering models…'),data=>{
        candidates=[...new Set(data.models)];
        renderCandidates();
        candidateBrowser.hidden=false;
        const modelCount=candidates.length;
        announce(editorStatus,data.total>modelCount?
          t(`已读取前 ${modelCount} 个候选模型，共 ${data.total} 个。`,`Loaded the first ${modelCount} of ${data.total} available models.`):
          t(`找到 ${modelCount} 个候选模型。`,`Available models found: ${modelCount}.`));
      });
    };
    renderSelected();
  }

  function addProvider(provider) {
    if(provider==='openai'){editOpenAI(add,provider);return;}
    const preset=presets.find(preset=>preset.id===provider);
    const profile=preset?savedProfiles?.find(item=>profilePreset(item)===preset):undefined;
    openForm({origin:add,provider,preset,profile});
  }

  add.onclick=()=>{
    if(profileBusy||openaiBusy)return;
    addProvider(savedProfiles?'gemini':'openai');
  };
  request().then(data=>{
    if(signal.aborted)return;
    renderProfiles(data.profiles);
  }).catch(error=>failure(customStatus,error));
  request(null,openaiEndpoint).then(data=>{
    if(!signal.aborted)renderOpenAI(data);
  }).catch(error=>{
    if(signal.aborted)return;
    failure(customStatus,error);
  });

  return {setLocalModels(models){
    ollama.hidden=!models.length;
    setConnectionStatus(ollama.querySelector('summary small'),models.length,false);
    ollama.querySelector('.set-provider-body').replaceChildren(...models.map(model=>displayModel(model)));
    updateAvailability();
  }};
}

function profilePreset(profile) {
  const protocol=profile.protocol??chatProtocol;
  if(protocol===chatProtocol){
    return new URL(profile.url).hostname===deepseekHost?presets[0]:undefined;
  }
  return presets.find(preset=>protocol===preset.protocol);
}

function setConnectionStatus(element,count,hasKey) {
  const keys=hasKey?1:0;
  const label=t(`模型（${count}）│ API 密钥（${keys}）`,`Models (${count}) │ API key (${keys})`);
  const wide=document.createElement('span');
  const compact=document.createElement('span');
  wide.textContent=label;
  compact.textContent=`${count} / ${keys}`;
  compact.title=label;
  element.replaceChildren(wide,compact);
}

function modelAction(label,id,action,iconType) {
  const button=document.createElement('button');
  button.type='button';
  button.setAttribute('aria-label',`${label} ${id}`);
  button.title=label;
  if(iconType){button.className='set-profile-icon';button.innerHTML=actionIcon(iconType);}
  else button.textContent=label;
  button.onclick=()=>action(button);
  return button;
}

function healthIndicator(healthy) {
  if(healthy===undefined)return null;
  const status=document.createElement('span');
  status.className=healthy?'set-health-dot is-healthy':'set-health-dot';
  status.setAttribute('role','img');
  status.setAttribute('aria-label',healthy?t('测试成功','Test passed'):t('测试失败','Test failed'));
  return status;
}

function displayModel(model,healthy) {
  const row=document.createElement('div');
  const title=document.createElement('span');
  row.className='set-model-row';
  const indicator=healthIndicator(healthy);
  if(indicator)row.append(indicator);
  title.textContent=model;
  row.append(title);
  return row;
}

function emptyNote(message) {
  const note=document.createElement('p');
  note.className='set-profile-note';
  note.textContent=message;
  return note;
}
