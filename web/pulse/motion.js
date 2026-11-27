const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const running = new Set();
const panels = new WeakMap();
const indicators = new WeakMap();

// Sample a critically damped spring. It settles quickly without overshooting
// the destination, so the selected control stays legible while moving.
const response = t => 1 - (1 + t) * Math.exp(-t);
const stops = Array.from({length: 21}, (_, i) => (response(i * .4) / response(8)).toFixed(4));
const spring = 'linear(' + stops.join(',') + ')';
const easing = CSS.supports('animation-timing-function', spring) ? spring : 'cubic-bezier(.2,0,0,1)';

export function motionAllowed() {
  return !reducedMotion.matches && typeof Element.prototype.animate === 'function';
}

export function animateElement(element, keyframes, options = {}) {
  if (!element || !motionAllowed()) return null;
  const animation = element.animate(keyframes, {duration: 210, easing, ...options});
  running.add(animation);
  animation.finished.then(() => running.delete(animation), () => running.delete(animation));
  return animation;
}

reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) for (const animation of running) animation.finish();
});

function pose(element) {
  const {transform, opacity} = getComputedStyle(element);
  return {transform, opacity};
}

function panelOrigin(dialog, trigger) {
  if (!trigger?.isConnected) return 'center';
  const source = trigger.getBoundingClientRect();
  const bounds = dialog.getBoundingClientRect();
  const clamp = v => Math.max(0, Math.min(100, v));
  return clamp(100 * (source.left + source.width / 2 - bounds.left) / bounds.width) + '% ' +
    clamp(100 * (source.top + source.height / 2 - bounds.top) / bounds.height) + '%';
}

function hiddenPose(mobile) {
  return mobile ? {transform: 'translateY(100%)', opacity: 1} :
    {transform: 'translateY(5px) scale(.92)', opacity: 0};
}

export function openPanel(dialog, trigger) {
  const previous = panels.get(dialog);
  if (previous && previous.phase !== 'closing') return;
  const mobile = dialog.classList.contains('pm-dialog');
  const from = previous ? pose(dialog) : hiddenPose(mobile);
  previous?.animation?.cancel();
  if (!previous) dialog.style.transformOrigin = mobile ? 'bottom center' : panelOrigin(dialog, trigger);
  const panel = {phase: 'opening', animation: null};
  panels.set(dialog, panel);
  dialog.dataset.pulsePhase = 'opening';
  const settled = () => {
    if (panels.get(dialog) !== panel) return;
    dialog.dataset.pulsePhase = panel.phase = 'open';
    panel.animation = null;
  };
  panel.animation = animateElement(dialog, [from, {transform: 'none', opacity: 1}], {duration: mobile ? 350 : 255});
  if (panel.animation) panel.animation.finished.then(settled, () => {});
  else settled();
}

export function closePanel(dialog, afterClose) {
  const previous = panels.get(dialog);
  if (previous?.phase === 'closing') return;
  const from = pose(dialog);
  previous?.animation?.cancel();
  const mobile = dialog.classList.contains('pm-dialog');
  const panel = {phase: 'closing', animation: null};
  panels.set(dialog, panel);
  dialog.dataset.pulsePhase = 'closing';
  const closed = () => {
    if (panels.get(dialog) !== panel) return;
    panels.delete(dialog);
    if (dialog.open) dialog.close();
    delete dialog.dataset.pulsePhase;
    afterClose?.();
  };
  panel.animation = animateElement(dialog, [from, hiddenPose(mobile)], {
    duration: mobile ? 205 : 145, easing: 'cubic-bezier(.4,0,.8,.45)', fill: 'both'
  });
  if (panel.animation) {
    const animation = panel.animation;
    animation.finished.then(() => { closed(); animation.cancel(); }, () => {});
  } else closed();
}

export function moveIndicator(group, from, button) {
  if (!group || !from || !button) return;
  const previous = indicators.get(group);
  const start = previous?.pill.getBoundingClientRect() || from.getBoundingClientRect?.() || from;
  previous?.stop();
  if (!motionAllowed()) return;
  const end = button.getBoundingClientRect();
  const bounds = group.getBoundingClientRect();
  if (!end.width || !group.offsetWidth || !group.offsetHeight) return;
  const sx = bounds.width / group.offsetWidth;
  const sy = bounds.height / group.offsetHeight;
  const style = getComputedStyle(button);
  const pill = document.createElement('span');
  pill.className = 'pulse-moving-pill';
  pill.setAttribute('aria-hidden', 'true');
  Object.assign(pill.style, {
    backgroundColor: style.backgroundColor, boxShadow: style.boxShadow,
    borderRadius: style.borderRadius,
    left: (end.left - bounds.left) / sx - group.clientLeft + 'px',
    top: (end.top - bounds.top) / sy - group.clientTop + 'px',
    width: end.width / sx + 'px', height: end.height / sy + 'px'
  });
  group.dataset.motionIndicator = '';
  group.append(pill);
  const animation = animateElement(pill, [
    { transform: 'translate(' + (start.left-end.left)/sx + 'px,' + (start.top-end.top)/sy + 'px) scale(' + start.width/end.width + ',' + start.height/end.height + ')' },
    { transform: 'none' }
  ], {duration: 265});
  const entry = {pill, stop};
  indicators.set(group, entry);
  function stop() {
    if (indicators.get(group) !== entry) return;
    indicators.delete(group);
    animation?.cancel();
    pill.remove();
    delete group.dataset.motionIndicator;
  }
  if (animation) animation.finished.then(stop, stop);
  else stop();
}
