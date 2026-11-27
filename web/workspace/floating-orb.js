const storageKey = 'sotto.workspace.floating-orb.v1';
const edge = 12;
const activationDistance = 6;
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};

export function mountFloatingOrb(button, compact) {
  const viewport = window.visualViewport;
  let saved = {};
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (data && typeof data === 'object') saved = data;
  } catch {}
  let gesture, suppressClick = false;
  const layout = () => compact.matches ? 'phone' : 'desktop';

  function limits() {
    const frame = button.getBoundingClientRect();
    const left = (viewport?.offsetLeft ?? 0) + edge;
    const top = (viewport?.offsetTop ?? 0) + edge;
    return {
      left, top,
      right: Math.max(left, left + (viewport?.width ?? innerWidth) - frame.width - edge * 2),
      bottom: Math.max(top, top + (viewport?.height ?? innerHeight) - frame.height - edge * 2),
    };
  }

  function place(x, y) {
    const {left, top, right, bottom} = limits();
    const nextX = clamp(x, left, right);
    const nextY = clamp(y, top, bottom);
    button.style.inset = nextY + 'px auto auto ' + nextX + 'px';
    return {
      x: (nextX - left) / Math.max(1, right - left),
      y: (nextY - top) / Math.max(1, bottom - top),
    };
  }

  function remember(point) {
    saved[layout()] = point;
    try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
  }

  function restore() {
    if (gesture?.dragging) return;
    const point = saved[layout()];
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) {
      button.style.removeProperty('inset');
      return;
    }
    const {left, top, right, bottom} = limits();
    place(left + point.x * (right - left), top + point.y * (bottom - top));
  }

  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    const {left, top} = button.getBoundingClientRect();
    gesture = {id: event.pointerId, startX: event.clientX, startY: event.clientY, left, top};
  });
  window.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.dragging) {
      if (Math.hypot(dx, dy) < activationDistance) return;
      button.setPointerCapture(event.pointerId);
      button.dataset.dragging = '';
      gesture.dragging = true;
      suppressClick = true;
    }
    gesture.position = place(gesture.left + dx, gesture.top + dy);
  }, {passive: true});
  window.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    if (gesture.position) remember(gesture.position);
    gesture = null;
    delete button.dataset.dragging;
  });
  function cancel(event) {
    if (gesture?.id !== event.pointerId) return;
    const dragging = gesture.dragging;
    gesture = null;
    delete button.dataset.dragging;
    if (dragging) restore();
  }
  button.addEventListener('lostpointercapture', cancel);
  window.addEventListener('pointercancel', cancel);
  button.addEventListener('click', event => {
    if (event.detail === 0 || !suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  });
  button.addEventListener('keydown', event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    const [dx, dy] = directions[event.key];
    const step = event.shiftKey ? 48 : 14;
    const {left, top} = button.getBoundingClientRect();
    remember(place(left + dx * step, top + dy * step));
  });

  compact.addEventListener('change', restore);
  viewport?.addEventListener('resize', restore);
  viewport?.addEventListener('scroll', restore);
  window.addEventListener('resize', restore);
  const observer = new ResizeObserver(restore);
  observer.observe(button);
  restore();
}
