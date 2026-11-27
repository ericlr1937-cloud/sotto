import {locale, t} from './locale.js';

export const tokenUsageChangeEvent = 'sotto-token-usage-change';
const usagePrefix = 'sotto.assistant.usage.';
// Separate counters keep replies saved by different tabs from overwriting each other.
const usageKey = usagePrefix + (globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random());
const empty = {inputTokens:0, outputTokens:0, totalTokens:0};
const format = new Intl.NumberFormat(locale);
let unsaved = empty;

function add(left,right) {
  return {inputTokens:left.inputTokens + right.inputTokens, outputTokens:left.outputTokens + right.outputTokens,
    totalTokens:left.totalTokens + right.totalTokens};
}

function hasUsage(usage) {
  return usage?.totalTokens > 0 && [usage.inputTokens,usage.outputTokens,usage.totalTokens]
    .every(count=>Number.isSafeInteger(count) && count >= 0);
}

function storedUsage(key) {
  try {
    const usage = JSON.parse(localStorage.getItem(key));
    if (hasUsage(usage)) return usage;
  } catch {}
  return empty;
}

export function recordTokenUsage(usage) {
  if (!hasUsage(usage)) return;
  unsaved = add(unsaved,usage);
  try {
    localStorage.setItem(usageKey,JSON.stringify(add(storedUsage(usageKey),unsaved)));
    unsaved = empty;
  } catch {}
  window.dispatchEvent(new Event(tokenUsageChangeEvent));
}

export function totalUsage() {
  try {
    return Object.keys(localStorage).filter(key=>key.startsWith(usagePrefix))
      .reduce((total,key)=>add(total,storedUsage(key)),unsaved);
  } catch { return unsaved; }
}

function usageContent() {
  const {totalTokens,inputTokens,outputTokens} = totalUsage();
  if (!totalTokens) return '<p class="ws-token-empty">'+t('暂无已报告的用量','No usage reported yet')+'</p>';
  return '<div class="ws-metric"><strong>'+format.format(totalTokens)+'</strong><span>'+t('累计','total')+'</span></div>'+
    '<dl class="ws-token-breakdown"><div><dt>'+t('输入','Input')+'</dt><dd>'+format.format(inputTokens)+'</dd></div>'+
    '<div><dt>'+t('输出','Output')+'</dt><dd>'+format.format(outputTokens)+'</dd></div></dl>';
}

export function renderTokenUsage() {
  return '<article class="ws-tile ws-token-usage" data-token-usage><div class="ws-card-head"><h2>'+
    t('Token 用量','Token usage')+'</h2></div><div class="ws-token-content" data-token-usage-content aria-live="polite">'+
    usageContent()+'</div><p class="ws-token-scope">'+t('Sotto AI · 此浏览器','Sotto AI · This browser')+'</p></article>';
}

export function refreshTokenUsage(root) {
  const content = root.querySelector('[data-token-usage-content]');
  if (content) content.innerHTML = usageContent();
}

window.addEventListener('storage',event=>{
  if (event.key === null || event.key?.startsWith(usagePrefix)) window.dispatchEvent(new Event(tokenUsageChangeEvent));
});
