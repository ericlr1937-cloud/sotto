import {modelFetch} from './pairing.js';
import {t} from './workspace/locale.js';

const key = 'nearvoice.asr';
const eventName = 'voice-model-change';
let inMemory;

export function selectedVoiceModel(status) {
  let id = inMemory;
  if (id === undefined) {
    try { id = localStorage.getItem(key); } catch {}
  }
  return status?.models?.some(model => model.id === id) ? id : 'auto';
}

export function resolvedVoiceModel(status) {
  const id = selectedVoiceModel(status);
  return status?.models?.find(model => model.id === (id === 'auto' ? status.defaultModel : id));
}

export function subscribeVoiceModel(listener) {
  const storage = event => { if (event.key === key || event.key === null) listener(); };
  window.addEventListener(eventName, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener('storage', storage);
  };
}

export async function loadVoiceModelStatus() {
  const response = await modelFetch('/api/status');
  if (!response.ok) throw new Error('Voice model status unavailable');
  return response.json();
}

export function mountVoiceModelSettings(container) {
  let active = true;
  let status;
  let preferencesSaved = true;
  const group = document.createElement('label');
  group.className = 'voice-model-settings';
  const label = document.createElement('span');
  label.textContent = t('语音识别模型', 'Speech recognition model');
  const select = document.createElement('select');
  const help = document.createElement('small');
  help.setAttribute('aria-live', 'polite');
  group.append(label, select);
  help.className = 'voice-model-help';
  container.replaceChildren(group, help);

  function render() {
    const models = status?.models || [];
    select.disabled = !models.length;
    if (!models.length) {
      select.replaceChildren(new Option(status ? t('当前入口不可用', 'Unavailable here') : t('正在读取模型…', 'Checking models…')));
      help.textContent = status?.canShowPairing || status?.paired
        ? t('这台 Mac 暂无可用的语音识别模型。', 'No speech recognition model is available on this Mac.')
        : status ? t('在运行服务的 Mac 上打开，或通过「我的」完成配对。', 'Open Sotto on the host Mac, or pair from Me.') : '';
      return;
    }
    select.replaceChildren(new Option(t('自动（优先 Handy）', 'Automatic (prefer Handy)'), 'auto'),
      ...models.map(model => new Option(model.name + (model.handyActive ? t(' · Handy 当前模型', ' · Active in Handy') : ''), model.id)));
    select.value = selectedVoiceModel(status);
    const name = resolvedVoiceModel(status)?.name;
    help.textContent = !preferencesSaved ? t('浏览器存储不可用，此选择仅在当前页面生效。', 'Browser storage is unavailable. This selection applies to this page.')
      : select.value === 'auto' && name ? t('当前使用 ', 'Currently using ') + name : '';
  }

  select.onchange = () => {
    try {
      localStorage.setItem(key, select.value);
      inMemory = undefined;
      preferencesSaved = true;
    } catch {
      inMemory = select.value;
      preferencesSaved = false;
    }
    window.dispatchEvent(new Event(eventName));
  };
  const unsubscribe = subscribeVoiceModel(render);
  render();
  loadVoiceModelStatus().then(result => {
    if (active) { status = result; render(); }
  }, () => {
    if (active) {
      select.replaceChildren(new Option(t('读取失败', 'Could not load models')));
      help.textContent = t('重新打开设置后可再试一次。', 'Reopen Settings to try again.');
    }
  });
  return () => { active = false; unsubscribe(); };
}
