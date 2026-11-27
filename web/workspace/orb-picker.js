import {icon} from '../icons.js';
import {mountVoiceOrb, previewDockOrbLevel, readOrbMaterial, selectOrbMaterial, setOrbTuning} from '../input-orb.js';
import {orbAppearanceChange, readOrbAppearance, setOrbAppearance} from '../orb-preferences.js';
import {getVoiceMicConstraints} from '../voice-audio.js';
import {t} from './locale.js';

const gallery = 'https://voiceorbs.vercel.app/';
const materials = {
  'particles-orb': t('粒子球', 'Particle Orb'),
  'galaxy-orb': t('银河', 'Galaxy Orb'),
  'grain-orb': t('胶片颗粒', 'Grain Orb'),
  'siri-sheet': t('玻璃光幕', 'Siri Sheet'),
  'aura-field': t('呼吸光环', 'Aura Field'),
};
const previousMaterials = {
  coral: t('珊瑚琉璃', 'Coral glass'),
  pearl: t('银色珍珠', 'Silver pearl'),
  wave: t('青蓝声纹', 'Soundwave'),
};

export function currentOrbName() {
  const current = readOrbMaterial();
  return materials[current] || previousMaterials[current];
}

// A silent example with short syllables and pauses. Real mic input follows its own audio stream.
const examplePeaks = [0,.15,.45,.21,0,.32,.78,.45,.15,0,0,.18,.57,.97,.63,.25,0,.54,.82,.34,0,0];
function configureAudition(dialog) {
  const host = dialog.querySelector('.ws-orb-feature');
  const example = dialog.querySelector('[data-orb-example]');
  const mic = dialog.querySelector('[data-orb-mic]');
  const status = dialog.querySelector('[data-orb-status]');
  let stopArt = mountVoiceOrb(host);
  let stopDockPreview;
  let stream = null, timer = 0, generation = 0, mode = 'idle';
  function setMode(next, message = '') {
    mode = next;
    const demo = mode === 'example';
    const live = mode === 'microphone' || mode === 'requesting';
    example.textContent = demo ? t('停止示例','Stop example') : t('模拟说话','Simulate speech');
    mic.textContent = mode === 'requesting' ? t('取消试麦','Cancel') : live ? t('结束试麦','Stop mic') : t('试麦克风','Test mic');
    example.setAttribute('aria-pressed', String(demo));
    mic.setAttribute('aria-pressed', String(live));
    status.textContent = message;
  }
  function reset(showIdle = true, message = '') {
    generation++;
    clearTimeout(timer);
    stopDockPreview?.();
    stopDockPreview = null;
    stopArt();
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    setMode('idle', message);
    stopArt = showIdle ? mountVoiceOrb(host) : () => {};
  }
  example.onclick = () => {
    if (mode === 'example') return reset();
    reset(false);
    setMode('example');
    const start = performance.now();
    const sampleMs = 170;
    function demoLevel() {
      const index = Math.min((performance.now() - start) / sampleMs, examplePeaks.length - 1);
      const a = Math.floor(index), b = Math.min(a + 1, examplePeaks.length - 1);
      return examplePeaks[a] + (examplePeaks[b] - examplePeaks[a]) * (index - a);
    }
    stopArt = mountVoiceOrb(host, 'listening', null, null, {demoLevel});
    stopDockPreview = previewDockOrbLevel(demoLevel);
    timer = setTimeout(reset, sampleMs * examplePeaks.length);
  };
  mic.onclick = async () => {
    if (mode === 'requesting' || mode === 'microphone') return reset();
    reset();
    if (!navigator.mediaDevices?.getUserMedia) {
      setMode('idle', t('当前浏览器无法试麦，可以点「模拟说话」。','Microphone unavailable. Try Simulate speech.'));
      return;
    }
    const attempt = generation;
    setMode('requesting', t('等待麦克风权限…','Waiting for microphone access…'));
    try {
      const input = await navigator.mediaDevices.getUserMedia({audio:getVoiceMicConstraints(), video:false});
      if (attempt !== generation || !dialog.open || document.hidden) {
        input.getTracks().forEach(track => track.stop());
        return;
      }
      stream = input;
      stopArt();
      stopArt = mountVoiceOrb(host, 'listening', stream);
      setMode('microphone', t('正在试麦，说句话看看。','Mic on. Try speaking.'));
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (stream === input) reset(true, t('麦克风已断开。','Microphone disconnected.'));
      }, {once:true});
    } catch (error) {
      if (attempt !== generation) return;
      reset(true, error.name === 'NotAllowedError'
        ? t('麦克风权限未开启，可以点「模拟说话」。','Mic access is off. Try Simulate speech.')
        : t('无法打开麦克风，请检查输入设备。','Could not open the mic. Check your input device.'));
    }
  };
  const onVisibility = () => {if (document.hidden && mode !== 'idle') reset();};
  const onPageHide = () => reset(false);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  setMode('idle');
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    reset(false);
  };
}

export function openOrbPicker(trigger) {
  if (document.querySelector('#ws-orb-picker')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'ws-orb-picker';
  dialog.className = 'ws-orb-picker';
  dialog.setAttribute('aria-labelledby', 'ws-orb-heading');
  const heading = t('球体外观', 'Orb appearance');
  const sample = ([id, name]) =>
    '<label class="ws-orb-sample"><input type="radio" name="orb-material" value="'+id+'">'+
    '<span class="ws-orb-stage" aria-hidden="true"><span class="ws-orb-swatch" data-material="'+id+'"></span></span>'+
    '<span class="ws-orb-sample-name">'+name+'</span><i aria-hidden="true">'+icon('check',12)+'</i></label>';
  const choices = Object.entries(materials).map(sample).join('');
  const classics = Object.entries(previousMaterials).map(sample).join('');
  dialog.innerHTML = '<header><h2 id="ws-orb-heading">'+heading+'</h2>'+
    '<button type="button" class="ws-orb-done">'+t('完成','Done')+'</button></header>'+
    '<div class="ws-orb-arena"><div class="ws-orb-feature-cell"><div class="ws-orb-feature ws-glass-orb" aria-hidden="true">'+
    '<span class="ws-orb-crest"></span></div></div>'+
    '<div class="ws-orb-listen"><strong data-orb-name></strong><div class="ws-orb-try">'+
    '<button type="button" data-orb-mic></button><button type="button" data-orb-example></button></div></div></div>'+
    '<p class="ws-orb-feedback" role="status" data-orb-status></p>'+
    '<div role="radiogroup" aria-labelledby="ws-orb-heading"><div class="ws-orb-samples">'+choices+'</div>'+
    '<details class="ws-orb-classics"><summary>'+t('经典款式','Classic styles')+'</summary>'+
    '<div class="ws-orb-samples">'+classics+'</div></details></div>'+
    '<div class="ws-orb-particle-options" data-orb-particle-options>'+
    '<div class="ws-orb-particle-controls"><label class="ws-orb-color" for="orb-color">'+t('粒子颜色','Particle color')+
    '<input id="orb-color" type="color"></label>'+
    '<label class="ws-orb-density" for="orb-density">'+t('密度','Density')+
    '<select id="orb-density"><option value="low">'+t('低','Low')+'</option>'+
    '<option value="medium">'+t('中','Medium')+'</option><option value="high">'+t('高','High')+'</option></select></label></div>'+
    '<label class="ws-orb-motion" for="orb-motion">'+t('粒子动效','Particle motion')+
    '<input id="orb-motion" type="checkbox" role="switch"><span aria-hidden="true"></span></label></div>'+
    '<div class="ws-orb-tuning">'+
    '<label for="orb-size">'+t('球体大小','Orb size')+'<output for="orb-size"></output></label>'+
    '<input id="orb-size" type="range" name="size" min="90" max="120" step="5">'+
    '<label for="orb-response">'+t('随声音放大','Voice expansion')+'<output for="orb-response"></output></label>'+
    '<input id="orb-response" type="range" name="response" min="0" max="35" step="1"></div>'+
    '<footer><a href="'+gallery+'" target="_blank" rel="noopener noreferrer">'+
    t('VoiceOrbs 全部款式','VoiceOrbs gallery')+' ↗</a>'+
    '<a class="ws-orb-source" target="_blank" rel="noopener noreferrer">'+
    t('查看这款原作','View original')+' ↗</a></footer>';
  document.body.append(dialog);
  const radios = Array.from(dialog.querySelectorAll('input[name="orb-material"]'));
  const sliders = Array.from(dialog.querySelectorAll('input[type="range"]'));
  const source = dialog.querySelector('.ws-orb-source');
  const classicSection = dialog.querySelector('.ws-orb-classics');
  const particleOptions = dialog.querySelector('[data-orb-particle-options]');
  const color = dialog.querySelector('#orb-color');
  const density = dialog.querySelector('#orb-density');
  const motion = dialog.querySelector('#orb-motion');
  function syncAppearance() {
    const appearance = readOrbAppearance();
    const current = appearance.material;
    dialog.querySelector('[data-orb-name]').textContent = currentOrbName();
    for (const radio of radios) radio.checked = radio.value === current;
    source.hidden = current === 'particles-orb' || !Object.hasOwn(materials, current);
    if (source.hidden) source.removeAttribute('href');
    else source.href = gallery+'orbs/'+current;
    particleOptions.hidden = current !== 'particles-orb';
    if (color.value !== appearance.color) color.value = appearance.color;
    density.value = appearance.density;
    motion.checked = appearance.motion;
    for (const slider of sliders) {
      const value = appearance[slider.name];
      const shown = slider.name === 'size' ? value+'%' :
        value === 0 ? t('关闭','Off') : '+'+value+'%';
      slider.value = String(value);
      dialog.querySelector('output[for="'+slider.id+'"]').textContent = shown;
      slider.setAttribute('aria-valuetext', shown);
    }
  }
  syncAppearance();
  const selected = radios.find(radio=>radio.checked) || radios[0];
  classicSection.open = classicSection.contains(selected);
  selected.autofocus = true;
  dialog.showModal();
  const stopAudition = configureAudition(dialog);
  const mountSwatches = hosts => Array.from(hosts, host =>
    mountVoiceOrb(host, 'idle', null, host.dataset.material));
  const stopPreviews = mountSwatches(dialog.querySelectorAll('[data-material]:not(.ws-orb-classics *)'));
  let stopClassics = [];
  function toggleClassics() {
    if (classicSection.open && !stopClassics.length) {
      stopClassics = mountSwatches(classicSection.querySelectorAll('[data-material]'));
    } else if (!classicSection.open) {
      stopClassics.forEach(stop => stop());
      stopClassics = [];
    }
  }
  toggleClassics();
  classicSection.addEventListener('toggle', toggleClassics);
  dialog.addEventListener('change', event=>{
    if (radios.includes(event.target)) selectOrbMaterial(event.target.value);
  });
  color.addEventListener('input', () => setOrbAppearance({color:color.value}));
  density.addEventListener('change', () => setOrbAppearance({density:density.value}));
  motion.addEventListener('change', () => setOrbAppearance({motion:motion.checked}));
  for (const slider of sliders) slider.addEventListener('input', () => {
    setOrbTuning({[slider.name]:slider.valueAsNumber});
  });
  const close = () => dialog.close();
  dialog.querySelector('.ws-orb-done').addEventListener('click', close);
  dialog.addEventListener('click', event=>{
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) close();
  });
  window.addEventListener(orbAppearanceChange, syncAppearance);
  window.addEventListener('hashchange', close);
  dialog.addEventListener('close', ()=>{
    window.removeEventListener(orbAppearanceChange, syncAppearance);
    window.removeEventListener('hashchange', close);
    stopPreviews.forEach(stop=>stop());
    classicSection.removeEventListener('toggle', toggleClassics);
    stopClassics.forEach(stop=>stop());
    stopAudition();
    dialog.remove();
    if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({preventScroll:true});
  }, {once:true});
}
