import { t } from './workspace/locale.js';
import {watchVoiceOrbInput} from './input-orb.js';
import {applyVoiceOutput, getVoiceMicConstraints, refreshVoiceAudio, selectedVoiceAudioDevice, subscribeVoiceAudioStatus} from './voice-audio.js';

const studio = [
  { name: t("林澈","Lin Che"), avatar: 1 },
  { name: t("江遥","Jiang Yao"), avatar: 2 },
  { name: t("周霁","Zhou Ji"), avatar: 3 },
];
const roomName = {
  demo: t('设计工作室', 'Design Studio'),
  live: t('双人语音', 'Two-person voice'),
};
const roomError = message => Object.assign(new Error(message), { name: 'RoomError' });
const escapeText = value => String(value).replace(/[&<>]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]));

function portrait(member) {
  return `<span class="tm-portrait" aria-hidden="true"><img src="assets/avatar-${member.avatar}.webp" alt=""></span>`;
}

function duration(session) {
  const start = session.kind === 'demo' ? session.started : session.connectedAt;
  const seconds = start ? Math.max(0, Math.floor((Date.now() - start) / 1000)) : 0;
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages = {
      403: t("房间连接已失效，请重新加入。","The room session has expired. Join again."),
      404: t("没有找到这个房间，请核对六位房间码。","Room not found. Check the six-digit room code."),
      409: t("房间里已有两人，请新建一个房间。","This room already has two people. Create a new room."),
      410: t("房间已关闭，请重新创建。","This room is closed. Create a new room."),
    };
    const error = roomError(messages[response.status] || t("房间服务暂时不可用，请稍后重试。","The room service is temporarily unavailable. Try again shortly."));
    error.status = response.status;
    throw error;
  }
  return data;
}

function mediaError(error) {
  if (error.name === 'NotAllowedError') return t("未取得麦克风权限，请在浏览器中允许后重试。","Allow microphone access in your browser and try again.");
  if (error.name === 'NotFoundError') return t("没有找到麦克风，请连接带麦耳机或选择可用输入。","No microphone was found. Connect a headset or select an available input.");
  if (error.name === 'NotReadableError') return t("麦克风暂时不可用，请检查系统输入设备。","The microphone is unavailable. Check your system input.");
  if (error.name === 'TypeError') return t("无法连接房间服务，请检查 Sotto 地址与网络后重试。","Could not reach the room service. Check the Sotto address and your network.");
  return error.name === 'RoomError' ? error.message : t("无法建立语音连接，请重试。","Could not establish a voice connection. Try again.");
}

export function setupTeam({ root, getDevice, toggleMic, connectDevice, addHistory, notify, onRoom, icon }) {
  let call = null;
  let dialog = null;
  let refreshTimer = null;
  let startAttempt = 0;
  const audio = document.createElement('audio');
  audio.hidden = true;
  audio.setAttribute('playsinline', '');
  document.body.append(audio);

  function button(action, label, symbol, style = 'light', disabled = false) {
    return `<button type="button" class="tm-button tm-${style}" data-team-action="${action}" ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol, 18) : ''}${label}</button>`;
  }

  function lobby() {
    return `<div class="tm-columns">
      <article class="tm-card tm-studio">
        <button type="button" class="tm-cover" data-team-action="preview" aria-label="${t("查看设计工作室及成员","View Design Studio and its members")}">
          <img class="tm-cover-art" src="assets/studio.webp" alt="">
          <span class="tm-photo-tag"><span class="tm-stack">${studio.map(portrait).join('')}</span>${t("3 位成员","3 members")}</span>
        </button>
        <div class="tm-studio-body"><h2>${roomName.demo}</h2>
          ${button('preview', t("预览通话","Preview call"), 'headphones', 'dark')}
        </div>
      </article>
      <div class="tm-side">
        <article class="tm-card tm-quick">
          <span class="tm-audio-icon">${icon('users', 24)}</span>
          <h2>${t("双人通话","Two-person call")}</h2>
          <p>${t("同一网络下，用六位房间码邀请对方。","Invite someone on the same network with a six-digit room code.")}</p>
          ${button('create', t("创建房间","Create room"), 'plus', 'dark')}
          ${button('join', t("输入房间码","Enter room code"), 'link')}
        </article>
      </div>
    </div>`;
  }

  function micMuted() {
    if (!call) return true;
    if (call.kind === 'live') return call.localMuted;
    if (call.needsResume) return true;
    const device = getDevice();
    return device.connected ? device.muted : call.localMuted;
  }

  function memberRow(face, name, detail, muted) {
    return `<li>${face}<div><strong>${name}</strong><span>${detail}</span></div><span class="tm-status-icon ${muted ? '' : 'tm-open'}">${icon(muted ? 'mic-off' : 'mic', 18)}</span></li>`;
  }

  function detail() {
    const demo = call.kind === 'demo';
    const muted = micMuted();
    const device = getDevice();
    const localInput = demo ? (call.lostDevice ? t("面罩已断开","Mask disconnected") : device.connected ? t("模拟面罩","Simulated mask") : t("预览麦克风","Preview microphone")) : escapeText(call.inputLabel || t("系统麦克风","System microphone"));
    const roomStatus = demo ? t("通话预览","Call preview") : call.connected ? t("语音已连接","Voice connected") : call.peerSeen ? t("正在连接语音","Connecting audio") : t("等待对方加入","Waiting for the other person");
    const face = (glyph) => `<span class="tm-portrait tm-glyph">${icon(glyph, 19)}</span>`;
    const roster = [memberRow(face('headphones'), t("我","You"), `${localInput} · ${muted ? t("已静音","Muted") : t("麦克风开启","Microphone on")}`, muted)];
    if (demo) {
      studio.forEach((m, i) => roster.push(memberRow(portrait(m), m.name, i === 0 ? t("麦克风开启","Microphone on") : t("已静音","Muted"), i !== 0)));
    } else if (call.peerSeen) {
      roster.push(memberRow(face('users'), t("通话成员","Participant"), call.remoteMuted ? t("已静音","Muted") : t("麦克风开启","Microphone on"), call.remoteMuted));
    }
    return `<div class="tm-columns tm-in-call">
      <article class="tm-card tm-stage">
        <div class="tm-stage-line"><span class="tm-session-status"><i></i>${roomStatus}</span><span data-team-duration>${duration(call)}</span></div>
        <div class="tm-stage-center">
          ${demo
            ? `<div class="tm-stage-portraits">${studio.map(portrait).join('')}</div>`
            : `<span class="tm-stage-mark">${icon('users',38)}</span>`}
          <h2>${roomName[call.kind]}</h2>
          ${demo ? '<p>'+t('无实时音频','No live audio')+'</p>' : `<button type="button" class="tm-room-code" data-team-action="copy" aria-label="${t("复制房间码","Copy room code")} ${call.code}">${t("房间码","Room code")} <b>${call.code}</b>${icon('copy',14)}</button>`}
        </div>
        <div class="tm-call-controls">
          ${demo && call.lostDevice ? button('reconnect', t("重新连接面罩","Reconnect mask"), 'bluetooth', 'on-stage') :
            button('mute', muted ? t("开启麦克风","Unmute") : t("静音","Mute"), muted ? 'mic-off' : 'mic', 'on-stage', !demo && call.inputLost)}
          ${button('leave', t("离开","Leave"), 'phone-off', 'hangup')}
        </div>
      </article>
      <article class="tm-card tm-members"><h3>${t("通话成员","Participants")} <span>${roster.length}</span></h3><ul>${roster.join('')}</ul>
        ${!demo && call.inputLost ? '<p class="tm-notice">'+t('输入已中断。重新连接麦克风后，请离开并重新加入。','Microphone input was interrupted. Reconnect your microphone, then leave and join again.')+'</p>' : ''}
        ${!demo && call.needsPlayback ? button('resume', t("确认输出并收听","Resume audio"), 'volume') : ''}
      </article>
    </div>`;
  }

  function render() {
    root.classList.add('tm-root');
    root.innerHTML = call ? detail() : lobby();
  }

  function activate(session) {
    call = session;
    onRoom(roomName[session.kind]);
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => {
      const timer = root.querySelector('[data-team-duration]');
      if (call && timer) timer.textContent = duration(call);
    }, 1000);
    render();
  }

  function startDemo() {
    if (call) return;
    const device = getDevice();
    activate({ kind: 'demo', started: Date.now(), localMuted: true, hadDevice: device.connected,
      lastDeviceMuted: device.muted, lostDevice: false, needsResume: false });
  }

  async function leave({ informServer = true } = {}) {
    startAttempt++;
    const ended = call;
    if (!ended) return;
    call = null;
    clearInterval(refreshTimer);
    if (ended.kind === 'live') {
      ended.stopOrbInput();
      ended.pc.close();
      ended.stream.getTracks().forEach(t => t.stop());
      audio.pause();
      audio.srcObject = null;
      if (informServer) post(ended.path + '/leave', { token: ended.token }).catch(() => {});
    }
    onRoom(null);
    addHistory({
      type: 'call', room: ended.kind, title: roomName[ended.kind],
      duration: duration(ended), connected: Boolean(ended.connectedAt),
      time: new Date().toISOString(),
    });
    render();
  }

  function syncDevice() {
    if (call?.kind !== 'demo') return;
    const { connected, muted } = getDevice();
    if (call.hadDevice && !connected) {
      call.localMuted = true;
      call.lostDevice = true;
      call.needsResume = true;
    }
    if (connected) {
      call.lostDevice = false;
      if (call.hadDevice && call.lastDeviceMuted && !muted) call.needsResume = false;
    }
    call.lastDeviceMuted = muted;
    call.hadDevice = connected;
    render();
  }

  function signal(session, message) {
    return post(session.path + '/signal', { token: session.token, message });
  }

  async function resumePlayback(session) {
    if (!audio.srcObject || call !== session) return;
    const request = ++session.playbackAttempt;
    try {
      await applyVoiceOutput(audio);
      if (call !== session || request !== session.playbackAttempt) return;
      await audio.play();
      if (request !== session.playbackAttempt) return;
      session.needsPlayback = false;
    } catch {
      if (request !== session.playbackAttempt) return;
      audio.pause();
      session.needsPlayback = true;
    }
    if (call === session) render();
  }

  function setUpPeer(session) {
    const pc = session.pc;
    session.stream.getTracks().forEach(track => pc.addTrack(track, session.stream));
    pc.ontrack = event => {
      if (call !== session) return;
      audio.srcObject = event.streams[0] || new MediaStream([event.track]);
      if (!session.needsPlayback) resumePlayback(session);
    };
    pc.onicecandidate = event => {
      if (event.candidate && call === session) {
        signal(session, { type: 'ice', candidate: event.candidate.toJSON() }).catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (call !== session) return;
      session.connected = pc.connectionState === 'connected';
      if (session.connected && !session.connectedAt) session.connectedAt = Date.now();
      if (pc.connectionState === 'failed') {
        notify(t("未能接通语音。请确认双方处于可互访的网络后重试。","Could not connect audio. Verify both devices can reach each other on the network and try again."));
        leave();
      } else {
        render();
      }
    };
    session.stream.getAudioTracks()[0].addEventListener('ended', () => {
      if (call !== session) return;
      session.inputLost = true;
      session.localMuted = true;
      signal(session, { type: 'mute', muted: true }).catch(() => {});
      render();
    });
  }

  async function handleMessage(session, message) {
    if (call !== session) return;
    const pc = session.pc;
    if (message.type === 'ready' && session.host && !session.peerSeen) {
      session.peerSeen = true;
      await pc.setLocalDescription(await pc.createOffer());
      await signal(session, { type: 'offer', sdp: pc.localDescription.sdp });
    } else if (message.type === 'offer' || message.type === 'answer') {
      session.peerSeen = true;
      await pc.setRemoteDescription({ type: message.type, sdp: message.sdp });
      for (const candidate of session.candidates.splice(0)) await pc.addIceCandidate(candidate);
      if (message.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        await signal(session, { type: 'answer', sdp: pc.localDescription.sdp });
      }
      await signal(session, { type: 'mute', muted: session.localMuted });
    } else if (message.type === 'ice') {
      if (pc.remoteDescription) await pc.addIceCandidate(message.candidate);
      else session.candidates.push(message.candidate);
    } else if (message.type === 'mute') {
      session.remoteMuted = message.muted === true;
    } else if (message.type === 'bye') {
      notify(t("对方已离开通话。","The other participant left the call."));
      leave({ informServer: false });
    }
    if (call === session && message.type !== 'ice') render();
  }

  async function poll(session) {
    let failures = 0;
    while (call === session) {
      try {
        const data = await post(session.path + '/events', { token: session.token });
        for (const message of data.messages) await handleMessage(session, message);
        failures = 0;
      } catch (error) {
        if (call !== session) return;
        if ([403, 404, 410].includes(error.status) || ++failures >= 4) {
          notify(t("房间连接已结束，请重新加入。","The room session ended. Join again."));
          leave();
          return;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  async function startLive(host, code, attempt) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      throw roomError(t("请使用 HTTPS 或本机 localhost 打开实时通话。","Use HTTPS or localhost on this computer for live calls."));
    }
    let credentials, stream, pc;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: getVoiceMicConstraints(), video: false });
      if (attempt !== startAttempt) return;
      refreshVoiceAudio();
      stream.getAudioTracks().forEach(track => { track.enabled = false; });
      credentials = await post(host ? '/api/rooms' : `/api/rooms/${code}/join`, {});
      if (!/^\d{6}$/.test(credentials.code) || !credentials.token) throw roomError(t("房间服务返回了无效的房间资料。","The room service returned invalid connection details."));
      if (attempt !== startAttempt) return;
      pc = new RTCPeerConnection({ iceServers: [] });
      const session = {
        kind: 'live', host, code: credentials.code, token: credentials.token, path: '/api/rooms/' + credentials.code,
        stream, pc, candidates: [], connectedAt: 0, localMuted: true, remoteMuted: true,
        connected: false, peerSeen: !host, needsPlayback: false, playbackAttempt:0, inputLost: false,
        inputLabel:stream.getAudioTracks()[0]?.label,
      };
      setUpPeer(session);
      if (!host) await signal(session, { type: 'ready' });
      if (attempt !== startAttempt) return;
      session.stopOrbInput = watchVoiceOrbInput(stream);
      activate(session);
      credentials = stream = pc = null;
      dialog?.close();
      poll(session);
    } finally {
      pc?.close();
      stream?.getTracks().forEach(track => track.stop());
      if (credentials?.token && /^\d{6}$/.test(credentials.code)) {
        post('/api/rooms/' + credentials.code + '/leave', { token: credentials.token }).catch(() => {});
      }
    }
  }

  function makeDialog(content, variant = '') {
    dialog = document.createElement('dialog');
    dialog.className = 'tm-dialog ' + variant;
    dialog.setAttribute('aria-labelledby', 'tm-dialog-title');
    dialog.innerHTML = `<button type="button" class="tm-dialog-x" aria-label="${t("关闭","Close")}">${icon('x', 18)}</button>${content}`;
    const el = dialog;
    document.body.append(el);
    el.addEventListener('close', () => { if (dialog === el) dialog = null; el.remove(); });
    el.addEventListener('cancel', () => { startAttempt++; });
    el.querySelector('.tm-dialog-x').onclick = () => { startAttempt++; el.close(); };
    el.addEventListener('click', event => { if (event.target === el) { startAttempt++; el.close(); } });
    el.showModal();
    return el;
  }

  function openDemoPreview() {
    if (call || dialog?.open) return;
    const el = makeDialog(`<div class="tm-preview-body">
      <img class="tm-preview-photo" src="assets/studio.webp" alt="">
      <div class="tm-preview-details">
        <h2 id="tm-dialog-title">${roomName.demo}</h2>
        <p>${t("可查看成员和试用静音，预览期间不会采集麦克风声音。","Preview the members and mute controls without capturing microphone audio.")}</p>
        <ul class="tm-preview-members">${studio.map(m => `<li>${portrait(m)}<span>${m.name}</span></li>`).join('')}</ul>
        ${button('enter-demo', t("开始预览","Start preview"), 'headphones', 'dark')}
      </div></div>`, 'tm-preview');
    el.querySelector('[data-team-action="enter-demo"]').onclick = () => {
      el.close();
      startDemo();
    };
  }

  function openForm(host, code = '') {
    if (call || dialog?.open) return;
    const el = makeDialog(`<form>
      <span class="tm-audio-icon">${icon(host ? 'phone' : 'link', 23)}</span>
      <h2 id="tm-dialog-title">${host ? t("创建语音房间","Create a voice room") : t("加入语音房间","Join a voice room")}</h2>
      <p>${t("双方在同一局域网打开同一个 Sotto 地址。请在「设备」中设好收音与耳机，加入时默认静音。","Open the same Sotto address on both devices while connected to the same local network. Set your microphone and headphones in Device. You join muted.")}</p>
      ${host ? '' : '<label for="tm-room-input">'+t('六位房间码','Six-digit room code')+'</label><input id="tm-room-input" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="000000" required>'}
      <p class="tm-form-error" role="alert" hidden></p>
      <button type="submit" class="tm-button tm-dark">${host ? t("创建房间","Create room") : t("加入房间","Join room")}</button>
      </form>`);
    if (!host) el.querySelector('input').value = /^\d{6}$/.test(String(code)) ? code : '';
    el.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const submit = el.querySelector('[type="submit"]');
      const errorBox = el.querySelector('[role="alert"]');
      const label = submit.textContent;
      const attempt = ++startAttempt;
      submit.disabled = true;
      submit.textContent = t("正在连接…","Connecting…");
      errorBox.hidden = true;
      try {
        await startLive(host, el.querySelector('input')?.value, attempt);
      } catch (error) {
        if (attempt === startAttempt) {
          errorBox.textContent = mediaError(error);
          errorBox.hidden = false;
        }
      } finally {
        submit.disabled = false;
        submit.textContent = label;
      }
    };
    if (!host) el.querySelector('input').focus();
  }

  async function toggle() {
    if (!call) return;
    if (call.kind === 'demo') {
      const device = getDevice();
      if (call.lostDevice) return;
      if (device.connected) {
        const resumeOnly = call.needsResume && !device.muted;
        call.needsResume = false;
        if (!resumeOnly) toggleMic();
      } else call.localMuted = !call.localMuted;
    } else {
      if (call.inputLost) return;
      call.localMuted = !call.localMuted;
      call.stream.getAudioTracks().forEach(track => { track.enabled = !call.localMuted; });
      signal(call, { type: 'mute', muted: call.localMuted }).catch(() => {});
    }
    render();
  }

  root.addEventListener('click', async event => {
    const action = event.target.closest('[data-team-action]')?.dataset.teamAction;
    if (action === 'preview') openDemoPreview();
    if (action === 'create') openForm(true);
    if (action === 'join') openForm(false);
    if (action === 'leave') leave();
    if (action === 'mute') toggle();
    if (action === 'reconnect') {
      if (connectDevice) connectDevice();
      else { location.hash = '#device'; notify(t("请在设备页重新连接面罩。","Reconnect your mask on the Device page.")); }
    }
    if (action === 'resume' && call) resumePlayback(call);
    if (action === 'copy' && call?.kind === 'live') {
      try { await navigator.clipboard.writeText(call.code); notify(t("房间码已复制。","Room code copied.")); }
      catch { notify(t('房间码','Room code') + ' ' + (call?.code || '')); }
    }
  });

  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (call?.kind !== 'live') return;
    call.playbackAttempt++;
    audio.pause();
    call.needsPlayback = true;
    call.localMuted = true;
    call.stream.getTracks().forEach(track => { track.enabled = false; });
    signal(call, { type: 'mute', muted: true }).catch(() => {});
    notify(t("音频设备发生变化，收听已暂停。请确认当前输出。","Your audio device changed. Check the current output, then resume audio."));
    render();
  });
  let outputId = selectedVoiceAudioDevice('output');
  subscribeVoiceAudioStatus(() => {
    const nextOutput = selectedVoiceAudioDevice('output');
    if (nextOutput === outputId) return;
    outputId = nextOutput;
    if (call?.kind !== 'live' || !audio.srcObject) return;
    audio.pause();
    resumePlayback(call);
  });
  window.addEventListener('pagehide', () => {
    if (call?.kind !== 'live') return;
    const { path, token } = call;
    navigator.sendBeacon?.(path + '/leave', new Blob([JSON.stringify({token})], {type:'application/json'}));
    leave({ informServer: false });
  });
  render();
  return {
    render, syncDevice, leave, openJoin: code => openForm(false, code),
    isBusy: () => Boolean(call || dialog?.querySelector('form [type="submit"]:disabled')),
  };
}
