import { t } from './locale.js';

const params = new URLSearchParams(location.search);
const embedded = params.get('embed') === '1';
document.body.classList.toggle('embedded', embedded);

const copy = {
  title: t('面罩三维预览', 'Mask in 3D'),
  scope: t('示例模型', 'Demo model'),
  mode: t('模型状态', 'Model configuration'),
  assembled: t('组装', 'Assembled'),
  exploded: t('拆解', 'Exploded'),
  reset: t('重置视角', 'Reset view'),
  retry: t('重试', 'Retry'),
  mouseHint: t('拖动旋转 · 滚轮缩放 · 点击零件', 'Drag to rotate · Scroll to zoom · Click a part'),
  touchHint: t('拖动旋转 · 双指缩放 · 轻点零件', 'Drag to rotate · Pinch to zoom · Tap a part'),
  keyboardHint: t('使用方向键旋转，加号与减号缩放。也可从零件列表选择。', 'Use arrow keys to rotate and plus or minus to zoom. You can also select from the parts list.'),
  canvas: t('可旋转的面罩模型', 'Rotatable mask model'),
  poster: t('示例面罩的斜前方视图', 'Three-quarter view of the demo mask'),
  parts: t('零件', 'Parts'),
  exterior: t('外观零件', 'Exterior parts'),
  interior: t('内部示例零件', 'Demo interior parts'),
  choosePart: t('点按模型或列表查看零件。', 'Select a part on the model or in the list.'),
  isolate: t('单独查看', 'Isolate part'),
  showAll: t('显示所有零件', 'Show all parts'),
  loading: t('正在加载三维模型…', 'Loading the 3D model…'),
  decoding: t('正在准备三维模型…', 'Preparing the 3D model…'),
  modelError: t('模型加载失败。', 'The model could not load.'),
  webglError: t('当前浏览器无法显示三维模型。', 'This browser cannot display the 3D model.'),
  contextLost: t('三维视图已中断。', 'The 3D view was interrupted.')
};

for (const element of document.querySelectorAll('[data-copy]')) element.textContent = copy[element.dataset.copy];
for (const element of document.querySelectorAll('[data-label]')) element.setAttribute('aria-label', copy[element.dataset.label]);
document.title = `${copy.title} · Sotto`;

// The offsets in millimetres separate faces for inspection in the GLB's +Z front, +Y up axes.
const categories = [
  {
    id: 'exterior',
    parts: [
      ['demo-cover', t('前盖', 'Front cover'), t('示例面罩外侧的盖板。', 'The outer cover of the demo mask.'), [0, 0, 105]],
      ['demo-indicator', t('指示区', 'Indicator'), t('前盖上的示例状态标记。', 'A sample status indicator on the cover.'), [15, 23, 143]],
      ['demo-base', t('罩体', 'Base'), t('示例模型的主体。', 'The main body of the demo model.'), [0, 0, -22]],
      ['demo-loops', t('耳挂', 'Ear loops'), t('罩体两侧的示例挂环。', 'Sample loops on either side of the body.'), [0, -12, -45]]
    ]
  },
  {
    id: 'interior',
    parts: [
      ['demo-liner', t('衬圈', 'Liner'), t('沿罩体轮廓排列的示例衬圈。', 'A sample liner following the outline of the body.'), [0, -29, 34]],
      ['demo-insert', t('内片', 'Insert'), t('前盖与罩体之间的示例内片。', 'A sample insert between the cover and the body.'), [0, 27, 63]]
    ]
  }
];

const page = document.querySelector('.mask-viewer');
const viewport = document.querySelector('#model-viewport');
const poster = document.querySelector('#model-poster');
const message = document.querySelector('#model-message');
const status = document.querySelector('#model-status');
const retry = document.querySelector('#retry-model');
const partName = document.querySelector('#part-name');
const partDetail = document.querySelector('#part-detail');
const isolateButton = document.querySelector('#isolate-part');
const resetButton = document.querySelector('#reset-model');
const modeButtons = Array.from(document.querySelectorAll('.model-modes button'));
const partGroups = document.querySelector('#part-groups');
const parts = new Map();
const accordions = new Map();
const state = { mode: 'assembled', selected: null, isolated: false };
let viewer;

poster.alt = copy.poster;
status.textContent = copy.loading;

for (const category of categories) {
  const group = document.createElement('details');
  const name = document.createElement('summary');
  const list = document.createElement('div');
  group.open = category.id === 'exterior';
  name.textContent = copy[category.id];
  list.className = 'part-list';
  group.append(name, list);
  partGroups.append(group);
  accordions.set(category.id, group);

  for (const [id, label, detail, offset] of category.parts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.part = id;
    button.setAttribute('aria-pressed', 'false');
    button.disabled = true;
    button.addEventListener('click', () => selectPart(id, true));
    list.append(button);
    parts.set(id, { id, label, detail, offset, button, group, internal: category.id === 'interior' });
  }
}

function setStatus(next, text = '') {
  page.dataset.state = next;
  const ready = next === 'ready';
  message.hidden = ready;
  poster.hidden = ready;
  retry.hidden = next !== 'error';
  status.textContent = text;
  resetButton.disabled = !ready;
  isolateButton.disabled = !ready;
  for (const button of modeButtons) button.disabled = !ready;
  for (const part of parts.values()) part.button.disabled = !ready;
}

function showSelectedPart() {
  const selected = state.selected;
  page.dataset.selected = selected?.id ?? '';
  page.dataset.isolated = String(state.isolated);
  partName.hidden = !selected;
  partName.textContent = selected?.label ?? '';
  partDetail.textContent = selected?.detail ?? copy.choosePart;
  isolateButton.hidden = !selected;
  isolateButton.setAttribute('aria-pressed', String(state.isolated));
  isolateButton.textContent = state.isolated ? copy.showAll : copy.isolate;
  if (selected) selected.group.open = true;
  for (const part of parts.values()) part.button.setAttribute('aria-pressed', String(part === selected));
}

function changeMode(mode) {
  state.mode = mode;
  state.isolated = false;
  if (mode === 'assembled' && state.selected?.internal) state.selected = null;
  page.dataset.mode = mode;
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  accordions.get('exterior').open = mode === 'assembled';
  accordions.get('interior').open = mode === 'exploded';
}

function selectPart(id, fromList = false) {
  const next = parts.get(id) ?? null;
  const reveal = fromList && next?.internal && state.mode === 'assembled';
  const refit = reveal || state.isolated;
  if (reveal) changeMode('exploded');
  if (next === state.selected && !reveal) return;
  state.selected = next;
  if (!next) state.isolated = false;
  showSelectedPart();
  viewer.refreshMaterials();
  if (refit) viewer.frameView();
}

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    if (button.dataset.mode === state.mode) return;
    changeMode(button.dataset.mode);
    showSelectedPart();
    viewer.refreshMaterials();
    viewer.frameView();
  });
}

isolateButton.addEventListener('click', () => {
  state.isolated = !state.isolated;
  showSelectedPart();
  viewer.refreshMaterials();
  viewer.frameView();
});
resetButton.addEventListener('click', () => viewer.frameView({ reset: true, animate: false }));
retry.addEventListener('click', () => location.reload());

if (embedded && window.parent !== window) {
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    window.parent.postMessage({ type: 'sotto:mask-viewer-close' }, location.origin);
  });
}

function createViewer(THREE, renderer) {
  const canvas = renderer.domElement;
  canvas.className = 'model-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', copy.canvas);
  canvas.setAttribute('aria-describedby', 'model-help');
  viewport.append(canvas);

  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.001, 5);
  const defaultDirection = new THREE.Vector3(-0.91, 0.34, 0.85).normalize();
  camera.position.copy(defaultDirection);

  const room = new THREE.RoomEnvironment();
  const environmentGenerator = new THREE.PMREMGenerator(renderer);
  const environmentTarget = environmentGenerator.fromScene(room, 0.03);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.8;
  environmentGenerator.dispose();
  room.dispose();

  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(-0.4, 0.65, 0.65);
  const fill = new THREE.DirectionalLight(0xffffff, 0.75);
  fill.position.set(0.45, 0.25, -0.55);
  scene.add(key, fill);

  const controls = new THREE.OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.rotateSpeed = 0.78;
  controls.minPolarAngle = 0.09;
  controls.maxPolarAngle = Math.PI - 0.09;
  controls.enabled = false;
  controls.addEventListener('change', requestPaint);
  controls.addEventListener('start', () => {
    if (motion) motion.camera = null;
  });

  const pickTarget = new THREE.WebGLRenderTarget(1, 1);
  const pickPixel = new Uint8Array(4);
  const modelMeshes = [];
  const selectionGlow = new THREE.Color(0xff8139).multiplyScalar(0.26);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let canDraw = false;
  let disposed = false;
  let requestId = 0;
  let model;
  let spread = 0;
  let motion;

  function requestPaint() {
    if (canDraw && !requestId) requestId = requestAnimationFrame(paint);
  }

  function paint(time) {
    requestId = 0;
    if (!canDraw) return;
    if (motion) {
      const portion = THREE.MathUtils.clamp((time - motion.start) / 420, 0, 1);
      const easing = portion * portion * (3 - 2 * portion);
      placeParts(THREE.MathUtils.lerp(motion.fromSpread, motion.toSpread, easing));
      if (motion.camera) {
        controls.target.lerpVectors(motion.fromTarget, motion.camera.target, easing);
        camera.position.lerpVectors(motion.fromPosition, motion.camera.position, easing);
        controls.update();
      }
      if (portion < 1) {
        requestPaint();
      } else {
        if (motion.camera) applyCameraFit(motion.camera);
        motion = null;
      }
    }
    renderer.render(scene, camera);
  }

  function placeParts(amount) {
    spread = amount;
    for (const part of modelMeshes) part.mesh.position.copy(part.home).addScaledVector(part.move, amount);
  }

  function refreshMaterials() {
    for (const part of modelMeshes) {
      const selected = part.id === state.selected?.id;
      part.mesh.visible = !state.isolated || selected;
      if (!part.material.emissive) continue;
      part.material.emissive.copy(selected && !state.isolated ? selectionGlow : part.emissive);
      part.material.emissiveIntensity = selected && !state.isolated ? 1 : part.emissiveIntensity;
    }
    requestPaint();
  }

  function cameraFit(direction, nextSpread) {
    const bounds = new THREE.Box3();
    const shift = new THREE.Vector3();
    const visibleParts = modelMeshes.filter((part) => part.mesh.visible);
    for (const part of visibleParts) {
      bounds.union(part.bounds.clone().translate(shift.copy(part.move).multiplyScalar(nextSpread)));
    }
    const target = bounds.getCenter(new THREE.Vector3());
    const fromCamera = new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), camera.up);
    const toCamera = fromCamera.clone().invert();
    const viewportY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.82;
    const viewportX = viewportY * camera.aspect;
    const point = new THREE.Vector3();
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    let nearest = -Infinity;

    // Fit both sides of the perspective frustum against the actual silhouette.
    for (const part of visibleParts) {
      shift.copy(part.move).multiplyScalar(nextSpread).sub(target);
      for (const sample of part.samples) {
        point.copy(sample).add(shift).applyMatrix4(toCamera);
        const lateral = point.z * viewportX;
        const vertical = point.z * viewportY;
        left = Math.min(left, point.x - lateral);
        right = Math.max(right, point.x + lateral);
        bottom = Math.min(bottom, point.y - vertical);
        top = Math.max(top, point.y + vertical);
        nearest = Math.max(nearest, point.z);
      }
    }

    target.add(point.set((left + right) / 2, (bottom + top) / 2, 0).applyMatrix4(fromCamera));
    const distance = Math.max((right - left) / (2 * viewportX), (top - bottom) / (2 * viewportY), nearest + 0.003);

    return {
      target,
      position: target.clone().addScaledVector(direction, distance),
      minDistance: distance * 0.43,
      maxDistance: distance * 3.5
    };
  }

  function applyCameraFit(fit) {
    controls.target.copy(fit.target);
    camera.position.copy(fit.position);
    controls.minDistance = fit.minDistance;
    controls.maxDistance = fit.maxDistance;
    controls.update();
  }

  function frameView({ reset = false, animate = true } = {}) {
    if (!modelMeshes.length) return;
    const direction = reset ? defaultDirection : camera.position.clone().sub(controls.target).normalize();
    const nextSpread = Number(state.mode === 'exploded');
    const fit = cameraFit(direction, nextSpread);

    if (!animate || reducedMotion.matches) {
      motion = null;
      placeParts(nextSpread);
      applyCameraFit(fit);
    } else {
      controls.minDistance = Math.min(controls.minDistance, fit.minDistance);
      controls.maxDistance = Math.max(controls.maxDistance, fit.maxDistance);
      motion = {
        start: performance.now(),
        fromSpread: spread,
        toSpread: nextSpread,
        fromTarget: controls.target.clone(),
        fromPosition: camera.position.clone(),
        camera: fit
      };
    }
    requestPaint();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    const aspect = width / height;
    renderer.setSize(width, height, false);
    if (aspect !== camera.aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      if (canDraw) frameView({ animate: false });
    }
    requestPaint();
  }

  function pick(clientX, clientY) {
    if (!canDraw) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
    const { width, height } = canvas;
    const aspect = camera.aspect;

    // A one-pixel depth pass identifies the nearest visible mesh without scanning CAD triangles on the CPU.
    try {
      for (const part of modelMeshes) part.mesh.material = part.pickMaterial;
      camera.setViewOffset(width, height, Math.floor(x * width), Math.floor(y * height), 1, 1);
      renderer.setRenderTarget(pickTarget);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(pickTarget, 0, 0, 1, 1, pickPixel);
    } finally {
      renderer.setRenderTarget(null);
      camera.aspect = aspect;
      camera.clearViewOffset();
      for (const part of modelMeshes) part.mesh.material = part.material;
    }
    return modelMeshes[pickPixel[0] - 1]?.id ?? null;
  }

  let tap;
  canvas.addEventListener('pointerdown', (event) => {
    tap = event.isPrimary && event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  canvas.addEventListener('pointermove', (event) => {
    if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 5) tap = null;
  });
  canvas.addEventListener('pointercancel', () => { tap = null; });
  canvas.addEventListener('pointerup', (event) => {
    if (tap?.id === event.pointerId) selectPart(pick(event.clientX, event.clientY));
    tap = null;
  });

  const keys = {
    ArrowLeft: () => controls.rotateLeft(-0.15),
    ArrowRight: () => controls.rotateLeft(0.15),
    ArrowUp: () => controls.rotateUp(-0.15),
    ArrowDown: () => controls.rotateUp(0.15),
    '+': () => controls.dollyIn(1.14),
    '=': () => controls.dollyIn(1.14),
    '-': () => controls.dollyOut(1.14)
  };
  canvas.addEventListener('keydown', (event) => {
    if (!canDraw || event.altKey || event.ctrlKey || event.metaKey || !Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    if (motion) motion.camera = null;
    keys[event.key]();
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    canDraw = false;
    controls.enabled = false;
    setStatus('error', copy.contextLost);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!model || disposed) return;
    controls.enabled = true;
    canDraw = true;
    setStatus('ready');
    requestPaint();
  });

  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(viewport);

  async function load() {
    const loader = new THREE.GLTFLoader().setMeshoptDecoder(THREE.MeshoptDecoder);
    const gltf = await loader.loadAsync('/assets/mask-model/mask.glb', (event) => {
      if (!event.lengthComputable || page.dataset.state !== 'loading') return;
      const percent = Math.floor(event.loaded / event.total * 10) * 10;
      const text = percent < 100 ? `${copy.loading} ${percent}%` : copy.decoding;
      if (status.textContent !== text) status.textContent = text;
    });
    if (disposed) {
      disposeModel(gltf.scene);
      return;
    }
    model = gltf.scene;
    scene.add(model);
    model.updateMatrixWorld(true);

    for (const config of parts.values()) {
      const mesh = model.getObjectByName(config.id);
      if (!mesh?.isMesh) throw new Error(`Missing mesh: ${config.id}`);
      const material = mesh.material;
      const positions = mesh.geometry.attributes.position;
      const samples = [];
      const step = Math.max(1, Math.floor(positions.count / 640));
      for (let index = 0; index < positions.count; index += step) {
        samples.push(new THREE.Vector3().fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld));
      }
      modelMeshes.push({
        id: config.id,
        mesh,
        material,
        emissive: material.emissive?.clone(),
        emissiveIntensity: material.emissiveIntensity,
        bounds: new THREE.Box3().setFromObject(mesh),
        samples,
        home: mesh.position.clone(),
        move: new THREE.Vector3(...config.offset).multiplyScalar(0.001),
        pickMaterial: new THREE.MeshBasicMaterial({
          color: new THREE.Color().setRGB((modelMeshes.length + 1) / 255, 0, 0),
          side: material.side,
          toneMapped: false
        })
      });
    }

    resize();
    frameView({ reset: true, animate: false });
    canDraw = !renderer.getContext().isContextLost();
    if (!canDraw) return;
    renderer.render(scene, camera);
    controls.enabled = true;
    setStatus('ready');
  }

  function disposeModel(root) {
    const textures = new Set();
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      for (const field of Object.values(object.material)) if (field?.isTexture) textures.add(field);
      object.material.dispose();
    });
    for (const texture of textures) {
      texture.dispose();
      texture.image?.close?.();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    canDraw = false;
    cancelAnimationFrame(requestId);
    sizeObserver.disconnect();
    controls.dispose();
    pickTarget.dispose();
    environmentTarget.dispose();
    for (const part of modelMeshes) part.pickMaterial.dispose();
    if (model) disposeModel(model);
    renderer.dispose();
    canvas.remove();
  }

  return { load, frameView, refreshMaterials, dispose };
}

async function start() {
  let THREE;
  try {
    THREE = await import('../vendor/mask-viewer/three-viewer.js');
  } catch (error) {
    console.error('Could not load the mask viewer.', error);
    setStatus('error', copy.modelError);
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    setStatus('unsupported', copy.webglError);
    return;
  }

  try {
    viewer = createViewer(THREE, renderer);
    await viewer.load();
  } catch (error) {
    console.error('Could not display the mask model.', error);
    if (viewer) viewer.dispose();
    else {
      renderer.dispose();
      renderer.domElement.remove();
    }
    setStatus('error', copy.modelError);
  }
}

window.addEventListener('pagehide', (event) => {
  if (!event.persisted) viewer?.dispose();
});
start();
