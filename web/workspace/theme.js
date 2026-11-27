import {t} from './locale.js';

export const paletteKey = 'sotto.workspace.palette.v1';
export const palettes = [
  {id:'amber', name:t('琥珀','Amber')},
  {id:'tide', name:t('海松','Sea pine')},
  {id:'iris', name:t('鸢尾','Iris')},
  {id:'workbench', name:t('经典工作台','Classic workspace')},
];
const valid = id => palettes.some(palette => palette.id === id);
function storedPalette() {
  try { return localStorage.getItem(paletteKey); } catch { return null; }
}
function apply(id) {
  document.documentElement.dataset.sottoPalette = valid(id) ? id : 'workbench';
}
export function selectPalette(id) {
  if (!valid(id)) return;
  apply(id);
  try { localStorage.setItem(paletteKey, id); } catch {}
}
export const currentPalette = () => document.documentElement.dataset.sottoPalette;
apply(storedPalette());
window.addEventListener('storage', event => {
  if (event.key === paletteKey || event.key === null) apply(storedPalette());
});
