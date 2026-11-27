import {t} from './workspace/locale.js';
import {canSelectVoiceOutput, getVoiceAudioChoices, getVoiceAudioStatus, hasVoiceOutputPicker, pickVoiceOutput,
  refreshVoiceAudio, requestVoiceAudioAccess, selectVoiceAudioDevice, selectedVoiceAudioDevice,
  subscribeVoiceAudioStatus} from './voice-audio.js';

function platformGuide(kind) {
  const ua = navigator.userAgent;
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1)) {
    return kind === 'input'
      ? {guide:t('打开「设置 → 蓝牙」连接带麦克风的设备。iPhone 和 iPad 由系统决定浏览器的麦克风输入。','Connect a microphone in Settings → Bluetooth. iPhone and iPad choose the browser’s microphone input automatically.')}
      : {guide:t('打开「设置 → 蓝牙」配对耳机。播放时打开「控制中心」，在播放卡片里点播放目的地并选择耳机。','Pair headphones in Settings → Bluetooth. While audio plays, open Control Center, tap Playback Destination in the media controls, and select your headphones.')};
  }
  if (/Android/i.test(ua) || /Android/i.test(platform)) {
    return {guide:kind === 'input'
      ? t('打开「设置 → 已连接的设备 → 配对新设备」，连接带麦克风的设备。可选输入由手机和浏览器决定。','Connect a microphone in Settings → Connected devices → Pair new device. Available inputs depend on your phone and browser.')
      : t('打开「设置 → 已连接的设备 → 配对新设备」连接耳机。播放时可在快捷设置的媒体卡片里切换输出（如手机支持）。','Pair your headphones in Settings → Connected devices → Pair new device. While audio plays, use the media card in Quick Settings to switch output if your phone provides that control.')};
  }
  if (/mac/i.test(platform)) {
    return {bluetooth:'x-apple.systempreferences:com.apple.BluetoothSettings',
      sound:'x-apple.systempreferences:com.apple.Sound-Settings.extension?' + kind,
      guide:kind === 'input'
        ? t('在「系统设置 → 蓝牙」连接设备，然后到「声音 → 输入」选择收音设备。','Connect the device in System Settings → Bluetooth, then select it in Sound → Input.')
        : t('在「系统设置 → 蓝牙」连接耳机，然后到「声音 → 输出」选择耳机。','Connect your headphones in System Settings → Bluetooth, then select them in Sound → Output.')};
  }
  if (/win/i.test(platform)) {
    return {bluetooth:'ms-settings:bluetooth', sound:'ms-settings:sound',
      guide:kind === 'input'
        ? t('在「设置 → 蓝牙和设备」连接设备，然后到「系统 → 声音 → 输入」选择。','Connect the device in Settings → Bluetooth & devices, then select it in System → Sound → Input.')
        : t('在「设置 → 蓝牙和设备」连接耳机，然后到「系统 → 声音 → 输出」选择。','Connect the headphones in Settings → Bluetooth & devices, then select them in System → Sound → Output.')};
  }
  return {guide:kind === 'input'
    ? t('打开系统的蓝牙设置连接麦克风，再到声音设置选择输入。','Connect your microphone in your system’s Bluetooth settings, then choose it as the input in Sound settings.')
    : t('打开系统的蓝牙设置连接耳机，再到声音设置选择输出。','Connect your headphones in your system’s Bluetooth settings, then choose them as the output in Sound settings.')};
}

export function setupAudioSettings({openSheet, icon}) {
  return function openAudioSettings(kind = 'output') {
    const input = kind === 'input';
    const platform = platformGuide(kind);
    const button = (id, label, glyph) => `<button class="button" data-audio="${id}" type="button">${icon(glyph,16)}${label}</button>`;
    const link = (href, label, glyph) => href ? `<a class="button" href="${href}" target="_top">${icon(glyph,16)}${label}</a>` : '';
    const defaultLabel = input ? t('系统默认输入','System default input') : t('系统默认输出','System default output');
    const browserPicker = !input && hasVoiceOutputPicker();
    const browserSelection = input ? Boolean(navigator.mediaDevices?.getUserMedia) : canSelectVoiceOutput();
    const canEnumerate = navigator.mediaDevices?.getUserMedia && browserSelection && !browserPicker;
    const browserActions = browserPicker ? button('pick',t('选择播放设备','Choose playback device'),'headphones') + button('default',t('使用系统输出','Use system output'),'volume')
      : canEnumerate ? button('scan',t('读取可用设备','Show available devices'),'audio-lines') : '';
    const systemActions = link(platform.bluetooth,t('打开蓝牙设置','Open Bluetooth settings'),'bluetooth') + link(platform.sound,t('打开声音设置','Open Sound settings'),'volume');
    let unsubscribe;
    openSheet(input ? t('收音设备','Microphone input') : t('外接耳机','External headphones'), `<div class="voice-audio-settings">
      <p class="sheet-note voice-audio-current" data-audio-current aria-live="polite"></p>
      ${browserSelection && !browserPicker ? `<label class="voice-audio-select"><span>${input?t('Sotto 收音设备','Sotto microphone'):t('Sotto 播放设备','Sotto playback device')}</span><select data-audio-select></select></label>` : ''}
      ${browserActions ? `<div class="sheet-actions">${browserActions}</div>` : ''}
      ${input ? `<p class="meta">${t('选择适用于下一次录音或加入通话。','This selection applies to the next recording or call you join.')}</p>` : ''}
      <p class="sheet-copy">${platform.guide}</p>
      ${systemActions ? `<div class="sheet-actions">${systemActions}</div>` : ''}
      <p data-audio-feedback class="meta" role="status"></p>
    </div>`, () => unsubscribe?.());
    const root = document.querySelector('.voice-audio-settings');
    const select = root.querySelector('[data-audio-select]');
    const feedback = root.querySelector('[data-audio-feedback]');
    const useDefault = root.querySelector('[data-audio="default"]');
    let optionSignature = '';
    let busy = false;

    function sync(status) {
      const id = selectedVoiceAudioDevice(kind);
      const label = status[kind + 'Label'];
      const selectedLabel = status[kind + 'Kind'] === 'selected' ? t('Sotto 已选','Selected in Sotto') : defaultLabel;
      root.querySelector('[data-audio-current]').textContent = [status[kind + 'Available'] ? selectedLabel : t('设备暂时不可用','Device unavailable'), label].filter(Boolean).join(' · ');
      if (useDefault) useDefault.hidden = !id;
      if (!select) return;
      const choices = getVoiceAudioChoices(kind);
      if (id && !choices.some(choice => choice.id === id)) choices.push({id,label:label || t('已选设备','Selected device')});
      const signature = JSON.stringify(choices);
      if (signature !== optionSignature) {
        select.replaceChildren(new Option(defaultLabel,''), ...choices.map(choice => new Option(choice.label,choice.id)));
        optionSignature = signature;
      }
      select.value = id;
      select.disabled = busy || !choices.length;
    }

    async function run(operation, source) {
      if (busy) return;
      busy = true;
      source.disabled = true;
      feedback.textContent = '';
      try {
        await operation();
        if (source.dataset.audio === 'scan' && !getVoiceAudioChoices(kind).length) {
          feedback.textContent = t('浏览器未提供其他设备。可以在系统声音设置中选择。','The browser has no additional devices to show. You can choose one in system Sound settings.');
        }
      } catch (error) {
        if (error.name === 'NotAllowedError' && source.dataset.audio === 'scan') {
          feedback.textContent = t('请允许麦克风权限以读取设备名称，或直接在系统声音设置中选择。','Allow microphone access to show device names, or choose one in system Sound settings.');
        } else {
          feedback.textContent = t('当前设备选择未更改。可在系统声音设置中切换。','Your selection is unchanged. You can switch devices in system Sound settings.');
        }
      } finally {
        source.disabled = false;
        busy = false;
        if (root.isConnected) sync(getVoiceAudioStatus());
      }
    }

    if (select) select.onchange = () => run(() => selectVoiceAudioDevice(kind,select.value),select);
    root.querySelector('[data-audio="scan"]')?.addEventListener('click', event => run(requestVoiceAudioAccess,event.currentTarget));
    root.querySelector('[data-audio="pick"]')?.addEventListener('click', event => run(pickVoiceOutput,event.currentTarget));
    useDefault?.addEventListener('click', event => run(() => selectVoiceAudioDevice(kind,''),event.currentTarget));
    unsubscribe = subscribeVoiceAudioStatus(sync);
    refreshVoiceAudio().then(() => { if (root.isConnected) sync(getVoiceAudioStatus()); });
  };
}
