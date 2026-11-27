import { icon } from '../icons.js';
import { modelFetch } from '../pairing.js';
import { language, locale, t } from './locale.js';

const endpoint = '/api/ai/capture';
const textLimit = 24000;
const isPending = capture => ['queued', 'running'].includes(capture?.status);
const jobLabels = {
  prompt: t('快捷问答', 'Quick ask'),
  selection: t('分析选中文字', 'Analyze selected text'),
  page: t('总结当前网页', 'Summarize this page'),
};
const kindLabels = {
  selection: t('选中文字', 'Selected text'),
  page: t('当前网页', 'Web page'),
};
const stateLabels = {
  queued: t('等待模型', 'Waiting for model'),
  running: t('正在整理…', 'Analyzing…'),
  done: t('已完成', 'Complete'),
  error: t('未完成', 'Failed'),
};
const errors = {
  capture_text_required: t('请先输入要分析的文字。', 'Enter text to analyze.'),
  capture_invalid_request: t('无法处理这次操作。', 'This action could not be processed.'),
  capture_not_found: t('这条快照已找不到。', 'This snapshot is no longer available.'),
  capture_local_model_required: t('找不到可用的本地模型。连接本地模型后再试。', 'No local model is available. Connect a local model and try again.'),
  capture_busy: t('正在处理快照，请稍后重试。', 'A snapshot is in progress. Try again shortly.'),
  assistant_busy: t('本地模型正在处理其他请求，请稍后重试。', 'The local model is busy. Try again shortly.'),
  assistant_timeout: t('本地模型响应超时。', 'The local model timed out.'),
  capture_unavailable: t('无法读取或保存快照。', 'Snapshots could not be loaded or saved.'),
  capture_interrupted: t('上次整理时服务已停止，请重试。', 'The service stopped while analyzing. Try again.'),
  assistant_unavailable: t('暂时无法使用本地模型。', 'The local model is temporarily unavailable.'),
};
const unavailable = t('暂时无法处理这条快照。', 'This snapshot could not be processed.');
const truncatedLabel = t('原文较长，快照基于开头部分。', 'The snapshot uses the beginning of the source text.');
const languageName = language === 'en' ? 'en' : 'zh';
const stamp = new Intl.DateTimeFormat(locale, {dateStyle: 'short', timeStyle: 'short'});
const excluded = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[data-capture-private]';

function node(tag, css, text) {
  const element = document.createElement(tag);
  if (css) element.className = css;
  if (text) element.textContent = text;
  return element;
}

function button(text, css, action) {
  const result = node('button', css, text);
  result.type = 'button';
  if (action) result.addEventListener('click', action);
  return result;
}

function labelFor(name, field) {
  const label = node('label', 'capture-field');
  label.append(node('span', '', name), field);
  return label;
}

function captureSubject(title, text, kind) {
  const cleanTitle = (title || '').trim();
  return [...(cleanTitle || text.replace(/\s+/g, ' '))].slice(0, 160).join('') || jobLabels[kind];
}

function captureDraft(kind, surface, text) {
  const source = text.trim();
  if (!source) return null;
  const title = surface.querySelector('h1,h2')?.textContent || document.title;
  const url = new URL(location.href);
  const chars = source.length > textLimit ? [...source] : null;
  url.searchParams.delete('capture');
  return {kind, title: captureSubject(title, source, kind), text: chars ? chars.slice(0, textLimit).join('') : source,
    url: url.href, truncated: chars?.length > textLimit, status: 'draft'};
}

function asDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? stamp.format(date) : '';
}

async function getSnapshots(data, id) {
  const opts = data ? {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data),
  } : {cache: 'no-store'};
  const path = id ? endpoint + '?id=' + encodeURIComponent(id) : endpoint;
  const reply = await modelFetch(path, opts).catch(() => { throw Error(unavailable); });
  const result = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(errors[result.error] || unavailable);
  return result;
}

export function mountQuickCapture(main, orb, {notify, openArchive, openAssistant, standalone = false, closeHost}) {
  let active, anchorPoint, menuSurface, archive, pollTimer, refreshing;
  let sending = false, failedPoll = false, fetchingSnapshot = false;
  let openRevision = 0;
  let captures = [];

  const menu = node('div', 'capture-menu');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Sotto AI');
  menu.hidden = true;
  const useSelection = button(jobLabels.selection, '', () => choose('selection'));
  const usePage = button(jobLabels.page, '', () => choose('page'));
  for (const control of [useSelection, usePage]) control.setAttribute('role', 'menuitem');
  menu.append(useSelection, usePage);

  const popup = node('dialog', 'capture-popup');
  popup.id = 'sotto-capture-popup';
  popup.toggleAttribute('data-standalone', standalone);
  popup.setAttribute('aria-labelledby', 'capture-popup-title');
  const head = node('header', 'capture-head');
  const mark = node('img', 'ws-mark');
  mark.src = 'workspace/brand.svg';
  mark.alt = '';
  const heading = node('h2', '', 'Sotto AI');
  heading.id = 'capture-popup-title';
  const mode = node('span', 'capture-mode', jobLabels.prompt);
  const title = node('div', 'capture-title');
  title.append(heading, mode);
  const close = button('', 'capture-close capture-dismiss', closePanel);
  close.innerHTML = icon('x', 17);
  close.setAttribute('aria-label', t('关闭快捷问答', 'Close quick chat'));
  close.title = close.getAttribute('aria-label');
  const newPrompt = button('', 'capture-close', () => openDraft({kind:'prompt', status:'draft', text:''}, orbPoint()));
  newPrompt.innerHTML = icon('plus', 17);
  newPrompt.setAttribute('aria-label', t('新问题', 'New prompt'));
  newPrompt.title = newPrompt.getAttribute('aria-label');
  const actionsMenu = node('details', 'capture-more');
  const actionsToggle = node('summary', 'capture-close');
  actionsToggle.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>';
  actionsToggle.setAttribute('aria-label', t('更多操作', 'More actions'));
  const quietActions = node('div', 'capture-more-actions');
  if (!standalone) quietActions.append(button(jobLabels.page, '', () => openPage({anchor:orb})));
  quietActions.append(button(t('快照', 'Snapshots'), '', () => {
    leavePanel();
    openArchive(active?.status === 'draft' ? undefined : active?.id);
  }), button(t('打开完整助手', 'Open full assistant'), '', () => {
    leavePanel();
    openAssistant();
  }));
  actionsMenu.append(actionsToggle, quietActions);
  head.append(mark, title, newPrompt, actionsMenu, close);

  const body = node('div', 'capture-body');
  const source = node('p', 'capture-source');
  const sourceChip = node('span', 'capture-chip');
  const sourceTitle = node('span', 'capture-source-title');
  source.append(sourceChip, sourceTitle);
  const clipped = node('p', 'capture-hint', truncatedLabel);
  const result = node('pre', 'capture-result');
  const state = node('p', 'capture-state');
  state.setAttribute('role', 'status');
  const original = node('textarea');
  original.rows = 3;
  original.maxLength = textLimit;
  const originalField = labelFor(t('原文', 'Source text'), original);
  const originalDetails = node('details', 'capture-original');
  const originalToggle = node('summary', '');
  originalToggle.setAttribute('aria-label',t('编辑原文','Edit source text'));
  const originalPreview = node('span','capture-original-preview');
  originalToggle.append(originalPreview);
  originalDetails.append(originalToggle,originalField);
  originalDetails.addEventListener('toggle',() => { if (popup.open) place(anchorPoint); });
  original.addEventListener('input',()=>{ originalPreview.textContent=original.value.trim(); });
  const form = node('form', 'capture-form');
  const instruction = node('textarea');
  instruction.setAttribute('data-capture-prompt', '');
  instruction.rows = 2;
  instruction.maxLength = 1000;
  instruction.placeholder = t('例如，只提取待办事项', 'For example, extract action items only');
  const instructionField = labelFor(t('交给 AI 的指令（选填）', 'Instruction for AI (optional)'), instruction);
  instructionField.classList.add('capture-question');
  const foot = node('footer', 'capture-actions');
  const viewSnapshot = button(t('在网页查看', 'View in workspace'), 'capture-quiet', () => {
    leavePanel();
    openArchive(active?.id);
  });
  const submit = button('', 'capture-primary');
  submit.type = 'submit';
  const submitLabel = node('span');
  const arrow = node('span', 'capture-send-arrow');
  arrow.innerHTML = icon('arrow-right', 15);
  arrow.setAttribute('aria-hidden', 'true');
  submit.append(submitLabel, arrow);
  const shortcut = node('kbd', 'capture-shortcut', /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ ↵' : 'Ctrl ↵');
  shortcut.setAttribute('aria-hidden', 'true');
  const composer = node('div', 'capture-composer');
  body.append(source, clipped, originalDetails, result, state);
  foot.append(viewSnapshot, shortcut, submit);
  composer.append(instructionField, foot);
  form.append(body, composer);
  popup.append(head, form);
  document.body.append(popup);
  form.addEventListener('submit', send);
  form.addEventListener('input', syncSubmit);
  instruction.addEventListener('keydown', event => {
    if (event.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!submit.disabled && !submit.hidden) form.requestSubmit(submit);
  });
  popup.addEventListener('click', event => {
    if (!actionsMenu.contains(event.target)) actionsMenu.open = false;
    if (event.target !== popup || standalone) return;
    const bounds = popup.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) closePanel();
  });
  popup.addEventListener('cancel', event => {
    event.preventDefault();
    dismissOrClose();
  });
  if (standalone) popup.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    dismissOrClose();
  });
  function dismissOrClose() {
    if (actionsMenu.open) {
      actionsMenu.open = false;
      actionsToggle.focus();
    } else closePanel();
  }
  popup.addEventListener('close', () => {
    actionsMenu.open = false;
    failedPoll = false;
    schedulePoll();
  });

  function place(point) {
    if (!point || standalone || matchMedia('(max-width:700px)').matches) {
      popup.removeAttribute('data-anchored');
      popup.style.removeProperty('--capture-left');
      popup.style.removeProperty('--capture-top');
      return;
    }
    const bounds = popup.getBoundingClientRect();
    const rightEdge = point.right ?? point.x;
    const onRight = rightEdge + 13 + bounds.width <= innerWidth - 12;
    const x = onRight ? rightEdge + 13 : point.x - bounds.width - 13;
    const y = Math.max(12, Math.min(point.y - 26, innerHeight - bounds.height - 12));
    popup.setAttribute('data-anchored', onRight ? 'left' : 'right');
    popup.style.setProperty('--capture-left', Math.max(12, x) + 'px');
    popup.style.setProperty('--capture-top', y + 'px');
    popup.style.setProperty('--capture-tip-top', Math.max(16, Math.min(point.y - y, bounds.height - 16)) + 'px');
  }

  function leavePanel() {
    openRevision++;
    fetchingSnapshot = false;
    if (popup.open) popup.close();
  }

  function closePanel() {
    leavePanel();
    closeHost?.();
    if (!standalone) orb?.focus({preventScroll: true});
  }

  function orbPoint() {
    const bounds = orb?.getBoundingClientRect();
    return bounds && {x: bounds.left, right: bounds.right, y: bounds.top + bounds.height / 2};
  }

  function showPanel() {
    actionsMenu.open = false;
    drawPopup();
    if (!popup.open) {
      if (standalone) popup.show();
      else popup.showModal();
    }
    place(anchorPoint);
    if (fetchingSnapshot || matchMedia('(pointer:coarse)').matches || instructionField.hidden) close.focus({preventScroll: true});
    else instruction.focus({preventScroll: true});
    schedulePoll();
  }

  function openDraft(draft, point) {
    if (!draft) {
      notify(errors.capture_text_required);
      return;
    }
    openRevision++;
    fetchingSnapshot = false;
    active = draft;
    anchorPoint = point;
    failedPoll = false;
    original.value = active.text;
    originalPreview.textContent = active.text;
    originalDetails.open = false;
    instruction.value = active.kind === 'prompt' ? active.text : active.instruction || '';
    showPanel();
  }

  function openManual() {
    if (fetchingSnapshot) {
      showPanel();
      return;
    }
    if (!active) openDraft({kind:'prompt', status:'draft', text:''}, orbPoint());
    else {
      anchorPoint = orbPoint();
      showPanel();
    }
  }

  async function openExisting(id) {
    if (active?.id === id) {
      openManual();
      return;
    }
    const revision = ++openRevision;
    fetchingSnapshot = true;
    anchorPoint = orbPoint();
    showPanel();
    try {
      const {capture} = await getSnapshots(null, id);
      if (revision !== openRevision) return;
      if (!capture || capture.id !== id) throw Error(unavailable);
      openDraft(capture, orbPoint());
    } catch {
      if (revision !== openRevision) return;
      fetchingSnapshot = false;
      if (!active) openManual();
      else showPanel();
      state.textContent = errors.capture_not_found;
    }
  }

  function drawPopup() {
    popup.toggleAttribute('data-loading', fetchingSnapshot);
    mode.textContent = fetchingSnapshot ? t('快照', 'Snapshot') : jobLabels[active?.kind] || jobLabels.prompt;
    actionsMenu.hidden = fetchingSnapshot;
    if (fetchingSnapshot) {
      newPrompt.hidden = source.hidden = clipped.hidden = originalDetails.hidden = result.hidden = composer.hidden = true;
      state.classList.add('is-pending');
      state.textContent = t('正在读取快照…', 'Loading snapshot…');
      return;
    }
    if (!active) return;
    const draft = active.status === 'draft';
    const pending = isPending(active);
    const manual = active.kind === 'prompt';
    popup.toggleAttribute('data-composing', manual && draft);
    newPrompt.hidden = draft && manual && !active.id;
    source.hidden = manual;
    sourceChip.textContent = kindLabels[active.kind] || '';
    sourceTitle.textContent = active.title || '';
    clipped.hidden = !active.truncated;
    originalDetails.hidden = !draft || manual;
    result.hidden = !active.summary || active.status !== 'done';
    if (result.textContent !== (active.summary || '')) result.textContent = active.summary || '';
    state.classList.toggle('is-pending', pending);
    state.textContent = failedPoll ? unavailable : (active.status === 'error'
      ? errors[active.error] || unavailable : pending ? stateLabels[active.status] : '');
    instructionField.firstElementChild.textContent = manual
      ? t('给 Sotto AI', 'Ask Sotto AI') : t('交给 AI 的指令（选填）', 'Instruction for AI (optional)');
    instruction.maxLength = manual ? 2400 : 1000;
    instruction.placeholder = manual ? t('输入想让 Sotto 帮你做的事…', 'What would you like help with?')
      : t('例如，只提取待办事项', 'For example, extract action items only');
    instructionField.hidden = pending || active.status === 'done';
    submit.hidden = pending || active.status === 'done';
    submitLabel.textContent = draft ? t('发送', 'Send') : t('重试', 'Retry');
    shortcut.hidden = !draft || submit.hidden;
    viewSnapshot.hidden = !active.id || draft;
    composer.hidden = instructionField.hidden && viewSnapshot.hidden;
    syncSubmit();
    if (popup.open) place(anchorPoint);
  }

  function syncSubmit() {
    if (!active || fetchingSnapshot) return;
    const field = active.kind === 'prompt' ? instruction : original;
    submit.disabled = sending || (active.status === 'draft' && !field.value.trim());
  }

  function openPage({anchor, surface = main, point} = {}) {
    const page = surface === main ? main.querySelector('.ws-view') || main : surface;
    const devicePage = main.querySelector('.ws-device-host:not([hidden]) iframe')?.contentDocument?.body;
    const bounds = anchor?.getBoundingClientRect();
    openDraft(captureDraft('page', page, page.innerText || devicePage?.innerText || ''),
      point || (bounds && {x: bounds.left, right: bounds.right, y: bounds.top + bounds.height / 2}));
  }

  async function send(event) {
    event.preventDefault();
    if (!active || fetchingSnapshot || sending || isPending(active)) return;
    const manual = active.kind === 'prompt';
    const compose = active.status === 'draft';
    const text = (manual ? instruction.value : original.value).trim();
    if (compose && !text) {
      state.textContent = errors.capture_text_required;
      if (!manual) originalDetails.open = true;
      (manual ? instruction : original).focus();
      return;
    }
    const request = active.id
      ? {action: 'run', id: active.id, ...(compose ? {text, truncated: active.truncated} : {})}
      : {action: 'create', kind: active.kind, title: manual ? [...text.replace(/\s+/g, ' ')].slice(0, 100).join('') : active.title,
        url: active.url, text, truncated: active.truncated, source: standalone ? 'companion' : 'web'};
    const target = active;
    sending = true;
    drawPopup();
    try {
      const customInstruction = manual && compose ? '' : instruction.value.trim();
      const payload = await getSnapshots({...request, instruction: customInstruction, language: languageName});
      if (!payload.capture) throw new Error(unavailable);
      if (active === target) {
        active = payload.capture;
        failedPoll = false;
      }
      updateList([payload.capture, ...captures.filter(item => item.id !== payload.capture.id)]);
    } catch (error) {
      if (active === target && !fetchingSnapshot) state.textContent = error.message || unavailable;
    } finally {
      sending = false;
      syncSubmit();
      schedulePoll();
    }
  }

  function closeMenu() {
    if (!menuSurface) return;
    menuSurface = null;
    menu.hidden = true;
    menu.remove();
  }

  function choose(kind) {
    const data = menuSurface;
    if (!data) return;
    closeMenu();
    if (kind === 'page') openPage(data);
    else openDraft(captureDraft('selection', data.surface, data.text), data.point);
  }

  document.addEventListener('contextmenu', event => {
    closeMenu();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const surface = target.closest('.wc-panel') || (main.contains(target) ? main : null);
    const selection = window.getSelection();
    const text = selection?.toString().trim();
    if (!text || !surface || selection.rangeCount !== 1 || target.closest(excluded)) return;
    const range = selection.getRangeAt(0);
    const ancestor = range.commonAncestorContainer;
    const common = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor : ancestor.parentElement;
    if (!surface.contains(common) || common.closest(excluded) ||
        [...common.querySelectorAll(excluded)].some(field => range.intersectsNode(field))) return;
    if ((event.clientX || event.clientY) && ![...range.getClientRects()].some(rect =>
      event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    event.preventDefault();
    const bounds = range.getBoundingClientRect();
    const point = {x: event.clientX || bounds.left, y: event.clientY || bounds.bottom};
    menuSurface = {surface, text, point};
    (target.closest('dialog:modal') || document.body).append(menu);
    menu.hidden = false;
    menu.style.left = Math.max(8, Math.min(point.x, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(point.y, innerHeight - menu.offsetHeight - 8)) + 'px';
    useSelection.focus({preventScroll: true});
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target)) closeMenu();
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      (document.activeElement === useSelection ? usePage : useSelection).focus();
    }
  });
  window.addEventListener('scroll', closeMenu, {passive: true});
  window.addEventListener('resize', () => {
    closeMenu();
    if (popup.open) place(anchorPoint);
  });

  function updateList(items) {
    captures = items;
    if (active?.id) {
      const job = items.find(item => item.id === active.id);
      if (job) active = job;
      drawPopup();
    }
    archive?.draw();
  }

  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const payload = await getSnapshots();
        if (!Array.isArray(payload.captures)) throw Error(unavailable);
        failedPoll = false;
        if (archive) archive.message.textContent = '';
        updateList(payload.captures);
      } catch {
        failedPoll = true;
        if (archive) archive.message.textContent = unavailable;
        if (popup.open) drawPopup();
      } finally {
        refreshing = null;
        schedulePoll();
      }
    })();
    return refreshing;
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    if (document.hidden || (!archive && !(popup.open && isPending(active)))) return;
    const waiting = popup.open && isPending(active) || captures.some(isPending);
    pollTimer = setTimeout(refresh, waiting ? 1250 : 4300);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (archive || popup.open && isPending(active))) void refresh();
    else schedulePoll();
  });

  function mountArchive(host) {
    const header = node('header', 'set-profile-heading ai-workspace-heading capture-archive-head');
    const titles = node('div', '');
    const title = node('h1', '', t('快照', 'Snapshots'));
    title.tabIndex = -1;
    titles.append(title, node('p', '', t('这里汇集悬浮球、网页和右键生成的分析。', 'Analysis from the orb, web workspace and right-click actions appears here.')));
    const refreshButton = button(t('刷新', 'Refresh'), 'capture-quiet', () => void refresh());
    header.append(titles, refreshButton);
    const message = node('p', 'ai-workspace-status', t('正在读取…', 'Loading…'));
    message.setAttribute('role', 'status');
    const rows = node('div', 'ai-workspace-rows capture-archive-rows');
    host.append(header, message, rows);
    let signature, linkId, confirmId;
    const attached = {message, draw, select};
    archive = attached;
    select();
    void refresh();

    function select() {
      linkId = new URLSearchParams(location.search).get('capture');
      draw();
    }

    function draw() {
      const next = JSON.stringify([captures, message.textContent]);
      if (next === signature && !linkId) return;
      signature = next;
      const openItems = new Set([...rows.querySelectorAll('details[open]')].map(item => item.dataset.capture));
      const focused = document.activeElement?.closest('[data-capture]');
      const focusOnSummary = focused?.querySelector('summary') === document.activeElement;
      const entries = captures.filter(capture => capture.status !== 'draft')
        .map(capture => makeRow(capture, openItems.has(capture.id) || capture.id === linkId));
      if (!entries.length && !message.textContent) entries.push(node('p', 'ai-workspace-empty',
        t('还没有快照。在网页选中文字后右键，或从悬浮球的菜单总结当前网页。',
          'No snapshots yet. Right-click selected text, or summarize this page from the orb menu.')));
      rows.replaceChildren(...entries);
      if (focusOnSummary) entries.find(entry => entry.dataset.capture === focused.dataset.capture)
        ?.querySelector('summary')?.focus({preventScroll: true});
      const deepLink = linkId && entries.find(entry => entry.dataset.capture === linkId);
      if (deepLink) {
        linkId = null;
        requestAnimationFrame(() => deepLink.scrollIntoView({block: 'nearest'}));
      }
    }

    function makeRow(capture, open) {
      const details = node('details', 'capture-archive-row');
      details.dataset.capture = capture.id;
      details.open = open;
      const top = node('summary', 'capture-archive-summary');
      const title = node('strong', '', capture.title || jobLabels[capture.kind]);
      const subtitle = [jobLabels[capture.kind], asDate(capture.completedAt || capture.createdAt),
        stateLabels[capture.status]].filter(Boolean).join(' · ');
      top.append(title, node('span', 'capture-meta', subtitle));
      details.append(top);
      const content = node('div', 'capture-archive-detail');
      if (capture.truncated) content.append(node('p', 'capture-hint', truncatedLabel));
      if (capture.status === 'done') content.append(node('pre', 'capture-result', capture.summary));
      else if (capture.status === 'error') content.append(node('p', 'capture-hint', errors[capture.error] || unavailable));
      if (capture.text) {
        const src = node('details', 'capture-archive-source');
        src.append(node('summary', '', t('查看原文', 'View source')), node('pre', 'capture-result', capture.text));
        content.append(src);
      }
      const actions = node('div', 'capture-actions');
      if (capture.summary && navigator.clipboard?.writeText) {
        actions.append(button(t('复制结果', 'Copy result'), 'capture-quiet', () => {
          navigator.clipboard.writeText(capture.summary).then(
            () => notify(t('已复制快照', 'Snapshot copied')),
            () => notify(t('无法复制快照', 'Could not copy snapshot')));
        }));
      }
      if (!isPending(capture)) {
        const remove = button(t('删除', 'Delete'), 'capture-quiet', async () => {
          if (confirmId !== capture.id) {
            confirmId = capture.id;
            remove.textContent = t('确认删除', 'Confirm deletion');
            return;
          }
          remove.disabled = true;
          try {
            const response = await getSnapshots({action: 'delete', id: capture.id});
            updateList(response.captures || captures.filter(item => item.id !== capture.id));
            titles.querySelector('h1').focus({preventScroll: true});
          } catch (error) {
            message.textContent = error.message || unavailable;
            remove.disabled = false;
          } finally {
            confirmId = null;
          }
        });
        details.addEventListener('toggle', () => {
          if (!details.open && confirmId === capture.id) {
            confirmId = null;
            remove.textContent = t('删除', 'Delete');
          }
        });
        actions.append(remove);
      }
      if (actions.childElementCount) content.append(actions);
      details.append(content);
      return details;
    }

    return () => {
      if (archive === attached) archive = null;
      schedulePoll();
    };
  }
  return {openManual, openExisting, openPage, mountArchive, readDeepLink: () => archive?.select()};
}
