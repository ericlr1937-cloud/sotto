import {icon} from '../icons.js';
import {modelFetch} from '../pairing.js';
import {mountVoiceModelSettings} from '../voice-settings.js';
import {language,t} from './locale.js';
import {currentPalette,palettes} from './theme.js';
import {currentOrbName} from './orb-picker.js';
import {rememberModelProviders,remoteModelErrors,remoteModelProvider,showTextModels,textModelKey} from './text-models.js';
import {modelProfilesSection,mountModelProfiles} from './model-profiles.js';

const modifierNames={control:'⌃',option:'⌥',shift:'⇧',command:'⌘'};
const modifierOrder=Object.keys(modifierNames);
const shortcutModifiers=Array.from({length:15},(_,i)=>modifierOrder.filter((_,index)=>(i+1)&(1<<index)))
  .filter(modifiers=>modifiers.some(name=>name!=='shift'));
const shortcutKeys=[
  ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ',key=>['Key'+key,key]),
  ...Array.from('0123456789',key=>['Digit'+key,key]),
  ['Space',t('空格','Space')],
  ...Array.from({length:12},(_,index)=>['F'+(index+1),'F'+(index+1)]),
];
const defaultVoiceShortcut={code:'KeyD',modifiers:['control','shift']};
const shortcutLabel=({code,modifiers})=>[...modifiers.map(name=>modifierNames[name]),shortcutKeys.find(([key])=>key===code)?.[1]].filter(Boolean).join(' ');
const shortcutIssues={
  'handy-conflict':t('这组按键已用于 Handy，请换一组。','Handy uses this shortcut. Choose another combination.'),
  'quick-conflict':t('这组按键用于打开 Sotto 快问，请换一组。','This shortcut opens Sotto Quick AI. Choose another combination.'),
  occupied:t('这组按键已被 macOS 或其他 App 占用，请换一组。','macOS or another app has reserved this shortcut. Choose another combination.'),
  invalid:t('这组快捷键无法使用。','This shortcut is invalid.'),
  unavailable:t('Sotto 暂时无法注册快捷键。','Sotto could not register the shortcut.'),
};

function voiceShortcutEditor(){
  const modifiers=shortcutModifiers.map(items=>'<option value="'+items.join('+')+'">'+items.map(name=>modifierNames[name]).join(' ')+'</option>').join('');
  const keys=shortcutKeys.map(([code,label])=>'<option value="'+code+'">'+label+'</option>').join('');
  return '<div class="set-row"><span>'+t('Sotto 语音输入','Sotto dictation')+'</span><span class="set-shortcut-value">'+
    '<kbd data-sotto-voice-binding>'+t('默认 ','Default ')+shortcutLabel(defaultVoiceShortcut)+'</kbd>'+
    '<button type="button" data-edit-voice-shortcut aria-expanded="false" aria-controls="sotto-voice-shortcut-editor" hidden>'+t('更改','Edit')+'</button></span></div>'+
    '<form id="sotto-voice-shortcut-editor" hidden>'+
    '<div class="set-row"><label for="sotto-voice-modifiers">'+t('修饰键','Modifiers')+'</label><select id="sotto-voice-modifiers">'+modifiers+'</select></div>'+
    '<div class="set-row"><label for="sotto-voice-key">'+t('按键','Key')+'</label><select id="sotto-voice-key">'+keys+'</select></div>'+
    '<div class="set-profile-actions"><button type="button" data-cancel-voice-shortcut>'+t('取消','Cancel')+'</button>'+
    '<button type="submit" class="set-profile-primary">'+t('确定','Confirm')+'</button></div></form>'+
    '<p class="set-model-status" role="status" data-voice-shortcut-status>'+t('在 Sotto Mac 应用中可更改语音快捷键。','Change this shortcut in the Sotto Mac app.')+'</p>';
}

function mountVoiceShortcut(container, signal){
  const bridge=window.webkit?.messageHandlers?.sottoVoiceShortcut;
  if(!bridge)return;
  const display=container.querySelector('[data-sotto-voice-binding]');
  const edit=container.querySelector('[data-edit-voice-shortcut]');
  const editor=container.querySelector('#sotto-voice-shortcut-editor');
  const modifier=editor.querySelector('#sotto-voice-modifiers');
  const key=editor.querySelector('#sotto-voice-key');
  const confirm=editor.querySelector('[type="submit"]');
  const cancel=editor.querySelector('[data-cancel-voice-shortcut]');
  const status=container.querySelector('[data-voice-shortcut-status]');
  const instructions=t('按一次开始录音，再按一次转写。','Press once to start recording, and again to transcribe.');
  let current=defaultVoiceShortcut,warning='';
  function render(response){
    current=response.binding;
    warning=shortcutIssues[response.warning]??'';
    display.textContent=shortcutLabel(current);
    status.textContent=warning||instructions;
  }
  function showEditor(show){
    editor.hidden=!show;
    edit.setAttribute('aria-expanded',String(show));
    status.textContent=warning||instructions;
    if(show){
      modifier.value=current.modifiers.join('+');
      key.value=current.code;
      modifier.focus();
    }else edit.focus();
  }
  async function load(){
    try{
      const response=await bridge.postMessage({action:'read'});
      if(signal.aborted)return;
      if(!response?.binding)throw Error();
      render(response);
      edit.hidden=false;
    }catch{if(!signal.aborted)status.textContent=shortcutIssues.unavailable;}
  }
  edit.onclick=()=>{if(!confirm.disabled)showEditor(editor.hidden);};
  cancel.onclick=()=>showEditor(false);
  editor.onsubmit=async event=>{
    event.preventDefault();
    if(confirm.disabled)return;
    confirm.disabled=cancel.disabled=true;
    try{
      const response=await bridge.postMessage({action:'write',code:key.value,modifiers:modifier.value.split('+')});
      if(signal.aborted)return;
      if(response?.binding){
        render(response);showEditor(false);
        status.textContent=t('已保存语音快捷键。','Dictation shortcut saved.');
      }else status.textContent=shortcutIssues[response?.error]??shortcutIssues.unavailable;
    }catch{if(!signal.aborted)status.textContent=shortcutIssues.unavailable;}
    finally{confirm.disabled=cancel.disabled=false;}
  };
  void load();
}

function colorChoices() {
  const items=palettes.map(p=>{
    const preview='<span class="set-preview" aria-hidden="true"><span class="set-preview-rail"><i></i><i></i><i></i></span>'+
      '<span class="set-preview-board"><i></i><i></i><i></i><svg viewBox="0 0 90 30" preserveAspectRatio="none"><path d="M0 28C17 27 14 14 29 17S47 28 57 12 72 17 90 1" fill="none" stroke="var(--s-chart)" stroke-width="3"/></svg></span></span>'+
      '<span class="set-color-name">'+p.name+'<i>'+icon('check',13)+'</i></span>';
    return '<button type="button" data-work="palette:'+p.id+'" data-preview-palette="'+p.id+'" title="'+p.name+'" aria-label="'+p.name+'" aria-pressed="'+(p.id===currentPalette())+'">'+preview+'</button>';
  }).join('');
  return '<div role="group" aria-label="'+t('工作台配色','Workspace palette')+'" class="set-palettes">'+items+'</div>';
}
export function settingsPage(){
  return '<div class="set-grid">'+
    '<section class="set-section"><h2>'+t('外观','Appearance')+'</h2><h3 class="set-palette-title">'+t('工作台配色','Workspace palette')+'</h3>'+colorChoices()+
    '<button type="button" class="set-row set-orb-row" data-work="orb-style" aria-haspopup="dialog"><span>'+t('球体外观','Orb appearance')+'</span><span class="set-orb-value">'+currentOrbName()+'</span>'+icon('chevron-right',14)+'</button>'+
    '<div class="set-row"><label for="ws-setting-lang">'+t('界面语言','Interface language')+'</label><select id="ws-setting-lang"><option value="zh"'+(language==='zh'?' selected':'')+'>简体中文</option><option value="en"'+(language==='en'?' selected':'')+'>English</option></select></div></section>'+
    '<section class="set-section"><h2>'+t('语音转录','Speech transcription')+'</h2><div class="set-speech"></div></section>'+
    '<section class="set-section set-shortcuts"><h2>'+t('快捷操作','Shortcuts')+'</h2>'+
    '<div class="set-row"><span>'+t('唤起桌面 AI','Open desktop AI')+'</span><kbd>⌥ ⇧ Space</kbd></div>'+
    voiceShortcutEditor()+
    '<div class="set-row" data-handy-shortcut hidden><span data-handy-shortcut-label></span><kbd></kbd></div>'+
    '</section>'+
    '<section class="set-section set-connections"><h2>'+t('设备连接','Device connections')+'</h2>'+
    '<button data-work="view:device">'+icon('device')+'<span>'+t('私密语音面罩','Privacy voice mask')+'</span>'+icon('chevron-right',16)+'</button>'+
    '<button data-work="audio:output">'+icon('headphones')+'<span>'+t('耳机与系统输出','Headphones & audio output')+'</span>'+icon('chevron-right',16)+'</button></section>'+
    '<section class="set-section set-connections"><h2>'+t('AI 助手','AI assistant')+'</h2>'+
    '<button data-work="view:ai-config">'+icon('chip')+'<span>'+t('AI 配置','AI configuration')+'</span>'+icon('chevron-right',16)+'</button></section></div>';
}

export function mountSettings(container, changeLanguage) {
  const cleanup=mountVoiceModelSettings(container.querySelector('.set-speech'));
  const controller=new AbortController();
  const orbValue=container.querySelector('.set-orb-value');
  window.addEventListener('sotto-orb-material-change',()=>{orbValue.textContent=currentOrbName();},{signal:controller.signal});
  container.querySelector('#ws-setting-lang').onchange=e=>changeLanguage(e.target.value);
  mountVoiceShortcut(container,controller.signal);
  fetch('/api/ui/shortcuts',{signal:controller.signal}).then(response=>response.ok?response.json():null).then(data=>{
    if(!data?.handy?.keys||controller.signal.aborted)return;
    const row=container.querySelector('[data-handy-shortcut]');
    const keys={alt:'⌥',option:'⌥',shift:'⇧',super:'⌘',cmd:'⌘',command:'⌘',control:'⌃',ctrl:'⌃',space:'Space'};
    row.querySelector('kbd').textContent=data.handy.keys.split('+').map(key=>keys[key.trim().toLowerCase()]??key.trim()).join(' ');
    row.querySelector('[data-handy-shortcut-label]').textContent=data.handy.pushToTalk?t('Handy 按住说话','Handy push to talk'):t('Handy 听写','Handy dictation');
    row.hidden=false;
  }).catch(()=>{});
  return ()=>{cleanup();controller.abort();};
}

export function aiConfigPage(){
  return '<div class="set-grid ws-ai-config">'+modelProfilesSection()+
    '<form class="set-section ws-ai-default"><h2>'+t('默认模型','Default model')+'</h2>'+
    '<div class="set-row"><label for="ws-setting-text">'+t('写作与分析','Writing and analysis')+'</label><select id="ws-setting-text" aria-describedby="ws-setting-model-status" disabled><option>'+t('正在读取…','Loading…')+'</option></select></div>'+
    '<footer class="set-default-actions"><p class="set-model-status" id="ws-setting-model-status" role="status"></p>'+
    '<div class="set-profile-actions"><button type="button" data-reset-default disabled>'+t('取消','Cancel')+'</button>'+
    '<button type="submit" class="set-profile-primary" disabled>'+t('确定','Confirm')+'</button></div></footer></form></div>';
}

export function mountAIConfig(container) {
  const form=container.querySelector('.ws-ai-default');
  const select=container.querySelector('#ws-setting-text');
  const status=container.querySelector('.set-model-status');
  const confirm=form.querySelector('[type=submit]');
  const reset=form.querySelector('[data-reset-default]');
  const controller=new AbortController();
  const signal=controller.signal;
  let models=[],providerStatus='',catalogRefresh=0,savedModel='',draftModel;
  function updateActions(message=providerStatus){
    reset.disabled=confirm.disabled=select.disabled||draftModel===undefined||draftModel===savedModel;
    status.textContent=message;
  }
  function renderModels(){
    showTextModels(select,models);
    savedModel=select.value;
    if(models.includes(draftModel))select.value=draftModel;
    else draftModel=undefined;
    select.disabled=false;
    updateActions();
  }
  window.addEventListener('storage',event=>{
    if(models.length&&(event.key===textModelKey||event.key===null))renderModels();
  },{signal});
  async function loadModels() {
    const refresh=++catalogRefresh;
    try {
      const response=await modelFetch('/api/analysis/models',{signal});
      const data=await response.json();
      if(signal.aborted||refresh!==catalogRefresh)return;
      if(response.ok){
        rememberModelProviders(data);
        models=data.models?.filter(model=>typeof model==='string')??[];
        providerStatus='';
        const bridge=data.providers?.bridge;
        if(bridge?.configured){
          providerStatus+=' '+(bridge.available?t('模型网关已连接。','Model gateway connected.'):
            remoteModelErrors[bridge.error]??t('模型网关暂不可用。','The model gateway is unavailable.'));
        }
      }
      if(!response.ok||!models.length){
        models=[];
        profileUI.setLocalModels([]);
        select.disabled=true;
        select.replaceChildren(new Option(t('暂无可用模型','No model available')));
        updateActions(response.status===403?t('在「设备 → 我的」中配对此 Mac。','Pair with the Mac in Devices → Me.'):
          t('启动本机模型，或添加模型连接。','Start a local model or add a model connection.'));
        return;
      }
      profileUI.setLocalModels(models.filter(model=>!remoteModelProvider(model)));
      renderModels();
    }catch{
      if(signal.aborted||refresh!==catalogRefresh)return;
      models=[];
      profileUI.setLocalModels([]);
      select.disabled=true;
      select.replaceChildren(new Option(t('模型服务未连接','Model service offline')));
      updateActions('');
    }
  }
  const profileUI=mountModelProfiles(container.querySelector('.set-profiles'),{signal,onChange:()=>{
    void loadModels();
    window.dispatchEvent(new Event('sotto-model-catalog-change'));
  }});
  void loadModels();
  select.onchange=()=>{draftModel=select.value;updateActions();};
  reset.onclick=()=>{draftModel=undefined;select.value=savedModel;updateActions();};
  form.onsubmit=event=>{
    event.preventDefault();
    if(confirm.disabled)return;
    try{
      localStorage.setItem(textModelKey,draftModel);
      savedModel=draftModel;
      draftModel=undefined;
      window.dispatchEvent(new Event('sotto-text-model-change'));
      updateActions(t('已保存默认模型。','Default model saved.'));
    }catch{updateActions(t('无法保存模型偏好。','Model preference could not be saved.'));}
  };
  return ()=>controller.abort();
}
