const media = navigator.mediaDevices;
const eventName = 'sotto-device-audio-status';
const listeners = new Set();
const selected = {input:null, output:null};
const emptyDevices = {input:[], output:[]};
let devices = emptyDevices;
let system = {};
let browser = {};
let mask = {maskConnected:false, maskMuted:true, maskSimulated:true, maskLink:'off', maskPowerOff:false, mode:'dictation'};
let pending;
let lastReport = '';
let lastChoices = '';
let peer;
let peerWindow;
let watching = false;

function headphones(label) {
  return /airpods|headphones?|headsets?|earbuds?|earphones?|beats (?:fit|studio|solo|flex)|耳機|耳机/i.test(label);
}

function localStatus() {
  const paths = {};
  for (const kind of ['input', 'output']) {
    const device = selected[kind];
    const available = !device || !devices[kind].length || devices[kind].some(item => item.deviceId === device.deviceId);
    paths[kind + 'Label'] = device?.label || browser[kind] || system[kind + 'Label'] || '';
    paths[kind + 'Kind'] = device ? 'selected' : 'default';
    paths[kind + 'Available'] = available;
  }
  return {...paths, ...mask, outputIsHeadphones:paths.outputAvailable && headphones(paths.outputLabel)};
}

export function getVoiceAudioStatus() {
  if (peerWindow && Array.from(document.querySelectorAll('iframe')).some(frame => frame.contentWindow === peerWindow)) return peer;
  return localStatus();
}

function report() {
  const value = getVoiceAudioStatus();
  const text = JSON.stringify(value);
  const choices = JSON.stringify([getVoiceAudioChoices('input'), getVoiceAudioChoices('output')]);
  const changed = text !== lastReport;
  if (!changed && choices === lastChoices) return;
  lastReport = text;
  lastChoices = choices;
  for (const listener of listeners) listener(value);
  if (changed && window.parent !== window) window.parent.postMessage({type:eventName, status:value}, location.origin);
}

function observe() {
  if (watching) return;
  watching = true;
  media?.addEventListener?.('devicechange', refreshVoiceAudio);
  window.addEventListener('focus', refreshVoiceAudio);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshVoiceAudio(); });
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.type !== eventName || !event.data.status) return;
    const frame = Array.from(document.querySelectorAll('iframe')).find(item => item.contentWindow === event.source);
    if (!frame || new URL(frame.src).pathname !== new URL('./voice.html', import.meta.url).pathname) return;
    peerWindow = event.source;
    peer = event.data.status;
    report();
  });
  report();
  refreshVoiceAudio();
}

export function subscribeVoiceAudioStatus(listener) {
  observe();
  listeners.add(listener);
  listener(getVoiceAudioStatus());
  return () => listeners.delete(listener);
}

export function setVoiceMaskStatus(status) {
  mask = {...mask, ...status};
  report();
}

function cleanLabel(label) {
  return label.replace(/^(default|默认)\s*[-–]\s*/i, '');
}

async function enumerate() {
  const list = await media?.enumerateDevices() || [];
  const visible = {...emptyDevices};
  const defaults = {};
  for (const kind of ['input', 'output']) {
    const candidates = list.filter(device => device.kind === 'audio' + kind);
    defaults[kind] = cleanLabel(candidates.find(device => device.deviceId === 'default')?.label || '');
    visible[kind] = candidates.filter(device => device.label && device.deviceId && !['default', 'communications'].includes(device.deviceId));
  }
  devices = visible;
  browser = defaults;
  report();
}

export async function refreshVoiceAudio() {
  if (!pending) {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    pending = Promise.allSettled([
      enumerate(),
      ...(local ? [fetch('/api/audio/defaults').then(async response => {
        if (response.ok) { system = await response.json(); report(); }
      })] : []),
    ]).finally(() => { pending = null; });
  }
  await pending;
  return getVoiceAudioStatus();
}

export function getVoiceAudioChoices(kind) {
  return devices[kind].map(device => ({id:device.deviceId, label:device.label}));
}

export function selectedVoiceAudioDevice(kind) { return selected[kind]?.deviceId || ''; }

export function getVoiceMicConstraints() {
  return selected.input ? {deviceId:{exact:selected.input.deviceId}} : true;
}

export function canSelectVoiceOutput() { return typeof HTMLMediaElement.prototype.setSinkId === 'function'; }
export function hasVoiceOutputPicker() { return canSelectVoiceOutput() && typeof media?.selectAudioOutput === 'function'; }

export async function requestVoiceAudioAccess() {
  const stream = await media.getUserMedia({audio:true});
  try { await enumerate(); }
  finally { stream.getTracks().forEach(track => track.stop()); }
}

async function commitOutput(device) {
  if (device && canSelectVoiceOutput()) await document.createElement('audio').setSinkId(device.deviceId);
  selected.output = device;
  report();
}

export async function pickVoiceOutput() {
  const device = await media.selectAudioOutput();
  await commitOutput(device);
  await refreshVoiceAudio();
}

export async function selectVoiceAudioDevice(kind, id) {
  const device = devices[kind].find(item => item.deviceId === id);
  if (id && !device) throw new DOMException('Audio device is unavailable', 'NotFoundError');
  if (kind === 'output') await commitOutput(device);
  else { selected.input = device; report(); }
}

export async function applyVoiceOutput(element) {
  const id = selected.output?.deviceId || '';
  if (canSelectVoiceOutput() && element.sinkId !== id) await element.setSinkId(id);
}
