export const defaultMaterial = 'particles-orb';
export const orbMaterialChange = 'sotto-orb-material-change';
export const orbTuningChange = 'sotto-orb-tuning-change';
export const orbAppearanceChange = 'sotto-orb-appearance-change';

const defaults = {material:defaultMaterial, size:110, response:20, color:'#a58cff', density:'medium', motion:true};
const materials = new Set(['particles-orb','galaxy-orb','grain-orb','siri-sheet','aura-field','coral','pearl','wave']);
const densities = new Set(['low','medium','high']);
const appearanceKey = 'sotto-orb-appearance';
const tuningKey = 'sotto-orb-tuning';
const materialKey = 'sotto-orb-material';
const endpoint = '/api/ui/orb';

export function isOrbMaterial(material) {
  return materials.has(material);
}

function within(value, fallback, min, max, step = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value / step) * step));
}

function normalize(value, base = defaults) {
  return {
    material:isOrbMaterial(value?.material) ? value.material : base.material,
    size:within(value?.size, base.size, 90, 120, 5),
    response:within(value?.response, base.response, 0, 35),
    color:typeof value?.color === 'string' && /^#[a-f\d]{6}$/i.test(value.color) ? value.color.toLowerCase() : base.color,
    density:densities.has(value?.density) ? value.density : base.density,
    motion:typeof value?.motion === 'boolean' ? value.motion : base.motion,
  };
}

function readStored(key, parse = true) {
  try {
    const raw = localStorage.getItem(key);
    return parse ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

function legacyPreferences() {
  const material = readStored(materialKey, false);
  const tuning = readStored(tuningKey);
  const values = normalize({...tuning, material});
  return {
    ...(isOrbMaterial(material) && {material:values.material}),
    ...(Number.isFinite(tuning?.size) && {size:values.size}),
    ...(Number.isFinite(tuning?.response) && {response:values.response}),
  };
}

const cache = readStored(appearanceKey);
let appearance = normalize(cache?.appearance ?? legacyPreferences());
let pending = cache?.pending ?? {};
let inFlight = {};
let migrateLegacy = !cache;
let revision = 0;
let saveTimer;
let reading = false;
let sending = false;

function updateCss() {
  const root = document.documentElement;
  root.style.setProperty('--sotto-orb-size-factor', appearance.size / 100);
  root.style.setProperty('--sotto-orb-particle-color', appearance.color);
  root.dataset.sottoOrbMotion = appearance.motion ? 'on' : 'off';
}

function apply(next) {
  const before = appearance;
  appearance = next;
  if (Object.keys(next).every(key => before[key] === next[key])) return;
  updateCss();
  if (before.material !== next.material) {
    window.dispatchEvent(new CustomEvent(orbMaterialChange, {detail:next.material}));
  }
  if (before.size !== next.size || before.response !== next.response) {
    window.dispatchEvent(new CustomEvent(orbTuningChange, {detail:readOrbTuning()}));
  }
  window.dispatchEvent(new CustomEvent(orbAppearanceChange, {detail:readOrbAppearance()}));
}

function store() {
  try {
    localStorage.setItem(appearanceKey, JSON.stringify({appearance, pending:{...inFlight, ...pending}}));
  } catch {
    // Keep the settings usable during this visit when browser storage is unavailable.
  }
}

function hasPending() {
  return Object.keys(pending).length > 0;
}

async function requestAppearance(options) {
  const response = await fetch(endpoint, {cache:'no-store', ...options});
  if (!response.ok) throw new Error('Orb preferences unavailable');
  const result = await response.json();
  if (!result.appearance || typeof result.configured !== 'boolean') throw new Error('Invalid orb preferences');
  return result;
}

async function save() {
  if (location.protocol === 'file:' || sending || !hasPending()) return;
  const patch = pending;
  pending = {};
  inFlight = patch;
  const version = revision;
  let succeeded = false;
  sending = true;
  try {
    const result = await requestAppearance({
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(patch),
      keepalive:true,
    });
    if (version === revision && !hasPending()) apply(normalize(result.appearance));
    succeeded = true;
  } catch {
    pending = {...patch, ...pending};
  } finally {
    sending = false;
    inFlight = {};
    store();
    if (hasPending() && (succeeded || revision !== version)) queueSave();
  }
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 180);
}

async function refresh() {
  if (location.protocol === 'file:' || document.hidden || reading || sending) return;
  if (hasPending()) {
    queueSave();
    return;
  }
  const version = revision;
  reading = true;
  try {
    const result = await requestAppearance();
    if (result.configured && revision === version && !sending && !hasPending()) {
      migrateLegacy = false;
      apply(normalize(result.appearance));
      store();
    }
  } catch {
    // Browser preferences remain usable without the local service.
  } finally {
    reading = false;
  }
}

export function readOrbAppearance() {
  return {...appearance};
}

export function setOrbAppearance(partial) {
  const next = normalize(partial, appearance);
  const changes = Object.fromEntries(Object.entries(next).filter(([key, value]) =>
    Object.hasOwn(partial, key) && value !== appearance[key]));
  if (!Object.keys(changes).length) return readOrbAppearance();
  revision++;
  pending = {...(migrateLegacy && legacyPreferences()), ...pending, ...changes};
  migrateLegacy = false;
  apply(next);
  store();
  queueSave();
  return readOrbAppearance();
}

export function readOrbMaterial() {
  return appearance.material;
}

export function selectOrbMaterial(material) {
  return setOrbAppearance({material}).material;
}

export function readOrbTuning() {
  return {size:appearance.size, response:appearance.response};
}

export function setOrbTuning(partial) {
  setOrbAppearance({size:partial.size, response:partial.response});
  return readOrbTuning();
}

updateCss();
window.addEventListener('storage', event => {
  if (event.key !== appearanceKey && event.key !== null) return;
  if (hasPending() || sending) return;
  revision++;
  apply(normalize(readStored(appearanceKey)?.appearance ?? legacyPreferences()));
});
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
window.addEventListener('pagehide', () => {
  // If the connection closes mid-save, the next visit will retry from browser storage.
  if (hasPending() && !sending) void save();
});
void refresh();
