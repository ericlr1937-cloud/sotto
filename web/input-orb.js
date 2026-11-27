import {
  defaultMaterial, isOrbMaterial, orbAppearanceChange, orbMaterialChange, readOrbAppearance, readOrbMaterial, readOrbTuning,
} from './orb-preferences.js';
import {mountParticleOrb} from './particle-orb.js';

export {orbMaterialChange, readOrbMaterial, readOrbTuning, selectOrbMaterial, setOrbTuning} from './orb-preferences.js';

const states = {
  idle: { speed: .82, warmth: .51, energy: .13 },
  typing: { speed: 1.48, warmth: .72, energy: .34 },
  listening: { speed: 1.04, warmth: .91, energy: .40 },
  thinking: { speed: 1.80, warmth: .22, energy: .67 },
};
const activeOrbs = new WeakMap();
const legacyMaterials = {coral: 0, pearl: 1, wave: 2};
const originalMaterials = new Set(['siri-sheet', 'aura-field', 'galaxy-orb', 'grain-orb']);

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const inputLevels = new Map();
const levelMessage = 'sotto-orb-mic-level';
const dockPreviewChange = 'sotto-orb-dock-preview-change';
const voicePath = new URL('./voice.html', import.meta.url).pathname;
let remoteLevel = 0, remoteTime = 0, sentLevel = 0, sentTime = 0;
let dockPreview;

function clampLevel(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function localLevel() {
  return Math.max(0, ...inputLevels.values());
}

export function previewDockOrbLevel(getLevel) {
  if (typeof getLevel !== 'function') return () => {};
  const preview = {getLevel};
  dockPreview = preview;
  window.dispatchEvent(new Event(dockPreviewChange));
  return () => {
    if (dockPreview !== preview) return;
    dockPreview = null;
    window.dispatchEvent(new Event(dockPreviewChange));
  };
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.data?.type !== levelMessage) return;
  const iframe = Array.from(document.querySelectorAll('iframe')).find(item => item.contentWindow === event.source);
  if (!iframe || new URL(iframe.src, location.href).pathname !== voicePath) return;
  remoteLevel = clampLevel(event.data.level);
  remoteTime = performance.now();
});

function reportInput() {
  if (window.parent === window || location.pathname !== voicePath) return;
  const level = localLevel();
  const now = performance.now();
  if (level === sentLevel && (!level || now - sentTime < 160)) return;
  sentLevel = level;
  sentTime = now;
  window.parent.postMessage({type:levelMessage, level}, location.origin);
}

// Observe the caller's existing input without opening or stopping its tracks.
export function watchVoiceOrbInput(stream) {
  const tracks = stream?.getAudioTracks() || [];
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!tracks.length || !Audio) return () => {};
  const id = Symbol();
  let audio, source, analyser, mute, samples, timer, time = 0, level = 0, stopped = false;

  function publish(next) {
    level = next;
    inputLevels.set(id, Math.round(level * 100) / 100);
    reportInput();
  }

  function sample() {
    if (tracks.every(track => track.readyState !== 'live')) { dispose(); return; }
    if (!tracks.some(track => track.enabled && !track.muted && track.readyState === 'live')) { publish(0); return; }
    analyser.getFloatTimeDomainData(samples);
    let meanSquare = 0;
    for (const value of samples) meanSquare += value * value;
    const rms = Math.sqrt(meanSquare / samples.length);
    const next = clampLevel((rms - .018) / .162);
    const now = performance.now();
    const dt = Math.min(100, time ? now - time : 32);
    time = now;
    const smoothed = next + (level - next) * Math.exp(-dt / (next > level ? 42 : 145));
    publish(smoothed < .005 ? 0 : smoothed);
  }

  function disconnect() {
    clearInterval(timer);
    source?.disconnect();
    analyser?.disconnect();
    mute?.disconnect();
    audio?.close().catch(() => {});
    audio = source = analyser = mute = samples = null;
    time = 0;
    if (inputLevels.has(id)) {
      level = 0;
      inputLevels.delete(id);
      reportInput();
    }
  }

  function update() {
    if (stopped) return;
    if (reduced.matches || document.hidden) { disconnect(); return; }
    if (audio) return;
    if (tracks.every(track => track.readyState !== 'live')) { dispose(); return; }
    try {
      audio = typeof Audio.prototype.setSinkId === 'function' ? new Audio({sinkId:{type:'none'}}) : new Audio();
      source = audio.createMediaStreamSource(stream);
      analyser = audio.createAnalyser();
      analyser.fftSize = 512;
      samples = new Float32Array(analyser.fftSize);
      mute = audio.createGain();
      mute.gain.value = 0;
      source.connect(analyser).connect(mute).connect(audio.destination);
      audio.resume().catch(() => {});
      timer = setInterval(sample, 32);
    } catch {
      disconnect();
    }
  }

  function dispose() {
    if (stopped) return;
    stopped = true;
    disconnect();
    reduced.removeEventListener('change', update);
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('pagehide', dispose);
    for (const track of tracks) track.removeEventListener('ended', onEnded);
  }

  function onEnded() {
    if (tracks.every(track => track.readyState !== 'live')) dispose();
  }

  reduced.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', dispose);
  for (const track of tracks) track.addEventListener('ended', onEnded);
  update();
  return dispose;
}

const vertex = `
  attribute vec2 point;
  varying vec2 position;
  void main() {
    position = point;
    gl_Position = vec4(point, 0., 1.);
  }
`;

const fragment = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
  varying vec2 position;
  uniform float phase;
  uniform float warmth;
  uniform float energy;
  uniform float pressure;
  uniform int material;

  vec3 coralGlass(vec3 normal) {
    float angle = .60 * sin(phase * .85) + normal.z * .56;
    float c = cos(angle);
    float s = sin(angle);
    vec2 q = mat2(c, -s, s, c) * normal.xy;
    float flow = phase * .78;
    float warp = sin(q.y * 4.1 + normal.z * 4.3 - flow);
    float fold = sin(q.x * 4.5 - q.y * 4.8 + normal.z * 3.0 + warp * 1.7 + flow * 1.05);
    float drift = sin(q.x * 3.5 + q.y * 6.1 + normal.z * 5.2 - flow * 1.17);
    float pigment = .5 + fold * (.30 + .07 * energy) + drift * .14;
    float warm = smoothstep(.20, .80, pigment + (warmth - .5) * .43);

    vec3 lilac = mix(vec3(.49, .37, .72), vec3(.78, .70, .92), smoothstep(.06, .62, pigment));
    vec3 coral = mix(vec3(.90, .40, .40), vec3(1., .71, .57), smoothstep(.40, .98, pigment));
    vec3 color = mix(lilac, coral, warm);
    float filament = pow(max(0., 1. - abs(pigment - .57) * 5.8), 2.6);
    color = mix(color, vec3(1., .80, .72), filament * (.12 + .19 * energy + .14 * pressure));

    vec3 light = normalize(vec3(-.46, .61, .89));
    float diffuse = max(0., dot(normal, light));
    color *= .77 + .26 * diffuse;
    float rim = pow(1. - normal.z, 2.6);
    float topEdge = clamp(.62 + normal.y * .53 - normal.x * .17, 0., 1.);
    vec3 rimColor = mix(vec3(.48, .35, .63), vec3(1., .86, .79), topEdge);
    color = mix(color, rimColor, rim * .68);
    float gloss = pow(diffuse, 10.) * .34 + pow(diffuse, 44.) * .30;
    float bounce = pow(max(0., dot(normal, normalize(vec3(.65, -.64, .42)))), 7.) * .13;
    return mix(color, vec3(1., .96, .91), gloss + bounce);
  }

  vec3 silverPearl(vec3 normal) {
    vec3 light = normalize(vec3(-.53, .55, .79));
    float diffuse = max(0., dot(normal, light));
    vec3 axis = normalize(vec3(-.34 + .18 * sin(phase * .62), .64, .66));
    float latitude = dot(normal, axis);
    float bend = .76 * sin(normal.x * 3.3 + normal.y * 1.9 - phase * .57);
    float silk = .5 + .5 * cos(latitude * 17. + bend - phase * 1.08);
    float tone = mix(.34 + .17 * diffuse, .68 + .23 * diffuse, silk);
    float seam = smoothstep(.67, 1., silk);
    tone = mix(tone, 1., seam * (.11 + .16 * pressure));
    float sheen = pow(diffuse, 12.) * .38 + pow(diffuse, 66.) * .39;
    tone = mix(tone, 1., sheen);
    float rim = pow(1. - normal.z, 3.4);
    float reflected = .40 + .37 * max(0., dot(normal.xy, vec2(.58, -.75)));
    tone = mix(tone, reflected, rim * .52);
    return mix(vec3(.91, .96, 1.), vec3(1.), tone) * tone;
  }

  vec3 audioWave(vec3 normal) {
    float diffuse = max(0., dot(normal, normalize(vec3(-.44, .55, .74))));
    float rim = pow(1. - normal.z, 4.);
    vec3 color = mix(vec3(.012, .030, .057), vec3(.036, .17, .22), diffuse * .68);
    color += rim * vec3(.044, .23, .28) * (.43 + .32 * normal.y);
    float x = normal.x;
    float y = normal.y + .20 * x;
    float envelope = smoothstep(.05, .86, normal.z);
    float strength = 0.;
    float halo = 0.;
    for (int index = 0; index < 5; index++) {
      float band = float(index) - 2.;
      float flow = x * 4.6 - phase * 1.76 + band * .52;
      float swing = (.13 + .07 * energy + .19 * pressure) * sin(flow);
      swing += .045 * sin(x * 8.5 + phase * .98 - band * .76);
      float distanceToLine = abs(y - band * .20 - swing * envelope);
      float brightness = (.92 - abs(band) * .15) * (.62 + .38 * envelope);
      float width = .018 + .010 * pressure;
      strength = max(strength, (1. - smoothstep(width, width + .024, distanceToLine)) * brightness);
      halo = max(halo, (1. - smoothstep(.008, .090, distanceToLine)) * brightness);
    }
    color += vec3(.014, .31, .30) * halo;
    color = mix(color, vec3(.36, 1., .97), strength * .90);
    float reflection = pow(diffuse, 28.) * .28;
    return mix(color, vec3(.53, .79, .82), reflection);
  }

  void main() {
    float radius = .89;
    vec2 p = (position - vec2(0., .012)) / radius;
    float distanceSquared = dot(p, p);
    if (distanceSquared > 1.04) discard;

    // Project a hemisphere so each pattern wraps around the curved edge.
    vec3 normal = vec3(p, sqrt(max(0., 1. - distanceSquared)));
    vec3 color;
    if (material == 1) color = silverPearl(normal);
    else if (material == 2) color = audioWave(normal);
    else color = coralGlass(normal);
    float alpha = 1. - smoothstep(.968, 1.025, distanceSquared);
    gl_FragColor = vec4(color, alpha);
  }
`;

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: true, antialias: false, depth: false, premultipliedAlpha: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const program = gl.createProgram();
  const positions = gl.createBuffer();
  for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteBuffer(positions);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, positions);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, 'point');
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const phase = gl.getUniformLocation(program, 'phase');
  const warmth = gl.getUniformLocation(program, 'warmth');
  const energy = gl.getUniformLocation(program, 'energy');
  const pressure = gl.getUniformLocation(program, 'pressure');
  const material = gl.getUniformLocation(program, 'material');

  return {
    paint(time, heat, motion, response, look) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(phase, time);
      gl.uniform1f(warmth, heat);
      gl.uniform1f(energy, motion);
      gl.uniform1f(pressure, response);
      gl.uniform1i(material, look);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteBuffer(positions);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function paintFallback(canvas, time, heat) {
  canvas.style.setProperty('--sotto-orb-x', `${46 + 33 * Math.cos(time)}%`);
  canvas.style.setProperty('--sotto-orb-y', `${49 + 26 * Math.sin(time * 1.25)}%`);
  canvas.style.setProperty('--sotto-orb-hue', 268 + 90 * heat);
}

function mountLegacyVisual(surface, material, mode, refresh) {
  const canvas = document.createElement('canvas');
  canvas.className = 'sotto-orb-canvas';
  canvas.dataset.orbMaterial = material;
  canvas.width = canvas.height = mode === 'idle' || mode === 'typing' ? 112 : 176;
  surface.append(canvas);
  let renderer;

  function restoreRenderer() {
    renderer = createRenderer(canvas);
    canvas.classList.toggle('sotto-orb-fallback', !renderer);
  }

  function loseRenderer(event) {
    event.preventDefault();
    renderer = null;
    canvas.classList.add('sotto-orb-fallback');
    refresh();
  }

  function restoreAndPaint() {
    restoreRenderer();
    refresh();
  }

  restoreRenderer();
  canvas.addEventListener('webglcontextlost', loseRenderer);
  canvas.addEventListener('webglcontextrestored', restoreAndPaint);
  return {
    paint(time, warmth, energy, pressure) {
      if (renderer) renderer.paint(time, warmth, energy, pressure, legacyMaterials[material]);
      else paintFallback(canvas, time, warmth);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', loseRenderer);
      canvas.removeEventListener('webglcontextrestored', restoreAndPaint);
      renderer?.dispose();
      canvas.remove();
    },
  };
}

function mountOriginalVisual(surface, material, mode, levelRef) {
  const art = document.createElement('div');
  art.className = 'sotto-voiceorbs-art';
  surface.append(art);
  let dispose, resizeObserver;

  import('./vendor/voiceorbs/voiceorbs.js').then(({mountVoiceOrbs, orbSize}) => {
    if (art.parentNode !== surface) return;
    const resize = () => {
      const size = Math.min(surface.clientWidth, surface.clientHeight);
      art.style.setProperty('--sotto-voiceorbs-scale', size / orbSize);
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(surface);
    resize();
    const state = mode === 'typing' ? 'listening' : mode;
    dispose = mountVoiceOrbs(art, material, state, levelRef);
  }).catch(error => {
    if (art.parentNode === surface) console.error('Unable to load VoiceOrbs', error);
  });

  return {
    dispose() {
      resizeObserver?.disconnect();
      dispose?.();
      art.remove();
    },
  };
}

// The caller owns the microphone stream. Mounting again replaces the earlier orb.
export function mountVoiceOrb(host, mode = 'idle', stream = null, material = null, options = {}) {
  if (!host) return () => {};
  activeOrbs.get(host)?.();
  mode = Object.hasOwn(states, mode) ? mode : 'idle';
  const {speed, warmth, energy} = states[mode];
  const followsPreference = material == null;
  let look = followsPreference ? readOrbMaterial() : material;
  if (!isOrbMaterial(look)) look = defaultMaterial;

  const surface = document.createElement('span');
  surface.className = 'sotto-orb-surface';
  surface.setAttribute('aria-hidden', 'true');
  surface.style.setProperty('--sotto-orb-voice-factor', '1');
  host.dataset.orbState = mode;
  host.append(surface);

  const demoLevel = typeof options?.demoLevel === 'function' ? options.demoLevel : null;
  const followsMic = options?.followMicrophone === true;
  const liveInput = mode === 'listening' && stream;
  const usesVoice = Boolean(demoLevel || followsMic || liveInput);
  const levelRef = usesVoice ? {current: 0} : undefined;
  const stopInput = liveInput ? watchVoiceOrbInput(stream) : null;
  let visual;
  let frame = 0, last = 0, phase = .9, pulse = 0, scale = 1;
  let appearance = readOrbAppearance();
  let connected = host.isConnected, stopped = false;

  function mountVisual() {
    host.dataset.orbMaterial = look;
    visual?.dispose();
    if (look === 'particles-orb') {
      visual = mountParticleOrb(surface, () => appearance, restart);
      return;
    }
    visual = originalMaterials.has(look)
      ? mountOriginalVisual(surface, look, mode, levelRef)
      : mountLegacyVisual(surface, look, mode, restart);
  }

  function volume() {
    if (demoLevel) return clampLevel(demoLevel());
    if (followsMic && dockPreview) return clampLevel(dockPreview.getLevel());
    const bridged = followsMic && performance.now() - remoteTime < 350 ? remoteLevel : 0;
    return Math.max(localLevel(), bridged);
  }

  function paint(elapsed) {
    const steady = isStill();
    const {response} = appearance;
    const level = steady || !usesVoice || response === 0 ? 0 : volume();
    const nextScale = 1 + level * response / 100;
    if (nextScale !== scale) {
      scale = nextScale;
      surface.style.setProperty('--sotto-orb-voice-factor', String(Math.round(scale * 1000) / 1000));
    }
    const voice = level * response / 35;
    if (levelRef) levelRef.current = voice;
    pulse = steady ? 0 : pulse * Math.exp(-elapsed * 5.9);
    const motion = Math.min(1, voice + pulse * .53);
    phase += steady ? 0 : elapsed * (speed + .65 * motion);
    const time = steady ? .9 : phase;
    visual.paint?.(time, warmth, energy, motion);
  }

  function isStill() {
    return reduced.matches || (look === 'particles-orb' && !appearance.motion);
  }

  function tick(now) {
    frame = 0;
    if (document.hidden || !connected || stopped) return;
    if (!last || now - last >= 30) {
      paint(last ? Math.min(.075, (now - last) / 1000) : 0);
      last = now;
    }
    if (!isStill() && (visual.paint || levelRef)) frame = requestAnimationFrame(tick);
  }

  function restart() {
    cancelAnimationFrame(frame);
    last = 0;
    tick(performance.now());
  }

  function updateAppearance(event) {
    appearance = event.detail;
    restart();
  }

  function impulse() {
    pulse = 1;
  }

  function updateMaterial() {
    look = readOrbMaterial();
    mountVisual();
    restart();
  }

  const observer = new MutationObserver(() => {
    if (surface.parentNode !== host || (connected && !host.isConnected)) dispose();
    else if (!connected && host.isConnected) {
      connected = true;
      restart();
    }
  });

  function dispose() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('visibilitychange', restart);
    reduced.removeEventListener('change', restart);
    window.removeEventListener(orbAppearanceChange, updateAppearance);
    if (followsMic) window.removeEventListener(dockPreviewChange, restart);
    if (followsPreference) window.removeEventListener(orbMaterialChange, updateMaterial);
    host.removeEventListener('sotto-orb-pulse', impulse);
    stopInput?.();
    visual.dispose();
    surface.remove();
    delete host.dataset.orbState;
    delete host.dataset.orbMaterial;
    activeOrbs.delete(host);
  }

  activeOrbs.set(host, dispose);
  observer.observe(document, {childList: true, subtree: true});
  document.addEventListener('visibilitychange', restart);
  reduced.addEventListener('change', restart);
  window.addEventListener(orbAppearanceChange, updateAppearance);
  if (followsMic) window.addEventListener(dockPreviewChange, restart);
  if (followsPreference) window.addEventListener(orbMaterialChange, updateMaterial);
  host.addEventListener('sotto-orb-pulse', impulse);
  mountVisual();
  restart();
  return dispose;
}

export function watchTypingOrb() {
  const selector = '.wc-compose-input, .wc-ai-source, [data-orb-input]';
  let field, floater, dispose, timeout, placement;

  function hide() {
    clearTimeout(timeout);
    cancelAnimationFrame(placement);
    dispose?.();
    floater?.remove();
    field?.classList.remove('sotto-orb-input');
    field?.style.removeProperty('--sotto-orb-input-clearance');
    field = floater = dispose = null;
  }

  function position() {
    if (!field.isConnected || !field.value || document.activeElement !== field || !field.getClientRects().length) {
      hide();
      return;
    }
    const bounds = field.getBoundingClientRect();
    const style = getComputedStyle(field);
    const rtl = style.direction === 'rtl';
    const size = Math.max(0, Math.min(31, bounds.height - 10)) * readOrbTuning().size / 100;
    const scrollbar = Math.max(0, field.offsetWidth - field.clientWidth
      - parseFloat(style.borderInlineStartWidth) - parseFloat(style.borderInlineEndWidth));
    const gap = scrollbar + 6;
    const top = field instanceof HTMLTextAreaElement ? -size * .32 : (bounds.height - size) / 2;
    const left = rtl ? bounds.left + gap : bounds.right - size - gap;
    const viewport = window.visualViewport;
    const viewLeft = viewport?.offsetLeft || 0;
    const viewTop = viewport?.offsetTop || 0;
    const viewRight = viewLeft + (viewport?.width || window.innerWidth);
    const viewBottom = viewTop + (viewport?.height || window.innerHeight);
    const orbTop = Math.max(bounds.top + top, viewTop + 6);
    const orbLeft = Math.min(Math.max(left, viewLeft + 6), viewRight - size - 6);
    const visible = orbTop + size <= viewBottom - 6 && bounds.bottom > orbTop
      && bounds.left < viewRight && bounds.right > viewLeft;
    field.style.setProperty('--sotto-orb-input-clearance', `${size + 12}px`);
    floater.style.width = floater.style.height = `${size}px`;
    floater.style.left = `${orbLeft}px`;
    floater.style.top = `${orbTop}px`;
    floater.style.visibility = visible ? '' : 'hidden';
    // Follow the field as the dialog or the mobile keyboard shifts.
    placement = requestAnimationFrame(position);
  }

  document.addEventListener('input', event => {
    const next = event.target;
    if (!next.matches?.(selector) || document.activeElement !== next) return;
    if (!next.value) {
      hide();
      return;
    }
    if (field !== next) {
      hide();
      field = next;
      field.classList.add('sotto-orb-input');
      floater = document.createElement('span');
      floater.className = 'sotto-orb-floater';
      floater.setAttribute('aria-hidden', 'true');
      if (typeof floater.showPopover === 'function') floater.popover = 'manual';
      (field.closest('dialog') || document.body).append(floater);
      floater.showPopover?.();
      dispose = mountVoiceOrb(floater, 'typing');
      position();
    }
    floater?.dispatchEvent(new Event('sotto-orb-pulse'));
    clearTimeout(timeout);
    timeout = setTimeout(hide, 1700);
  });
  document.addEventListener('focusout', event => { if (field === event.target) hide(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  window.addEventListener('pagehide', hide);
}
