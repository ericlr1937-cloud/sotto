import {icon} from '../icons.js';
import {t} from './locale.js';
import {shortTextModelLabel} from './text-models.js';

export function mountAssistantModelPicker(select, openSettings) {
  const container = document.createElement('div');
  container.className = 'sa-model-picker';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'sa-model-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  const caption = document.createElement('span');
  trigger.append(caption);
  trigger.insertAdjacentHTML('beforeend', icon('chevron-down', 13));
  const menu = document.createElement('div');
  menu.id = 'sa-model-menu';
  menu.className = 'sa-model-menu';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('AI 模型','AI model'));
  trigger.setAttribute('aria-controls', menu.id);
  select.hidden = true;
  container.append(select, trigger, menu);

  const isOpen = () => menu.matches(':popover-open');
  let items = [];
  let optionSignature;

  function close() {
    if (isOpen()) menu.hidePopover();
  }

  function sync() {
    const label = select.value ? shortTextModelLabel(select.value) : t('选择模型','Select model');
    caption.textContent = label;
    trigger.setAttribute('aria-label', t('AI 模型，','AI model, ') + label);
    trigger.title = label;
    trigger.disabled = select.disabled;
    for (const item of menu.querySelectorAll('[role=menuitemradio]')) {
      item.setAttribute('aria-checked', String(item.dataset.model === select.value));
    }
    if (select.disabled) close();
  }

  function setOptions() {
    const optionGroups = [...select.querySelectorAll('optgroup')];
    const signature = JSON.stringify(optionGroups.map(group=>[group.label,[...group.children].map(option=>option.value)]));
    if (signature === optionSignature) {
      sync();
      return;
    }
    optionSignature = signature;
    close();
    const groups = optionGroups.map(optionGroup => {
      const group = document.createElement('div');
      group.className = 'sa-model-group';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', optionGroup.label);
      const heading = document.createElement('div');
      heading.className = 'sa-model-group-title';
      heading.setAttribute('aria-hidden', 'true');
      heading.textContent = optionGroup.label;
      group.append(heading);
      for (const option of optionGroup.children) {
        const item = document.createElement('button');
        item.type = 'button';
        item.tabIndex = -1;
        item.className = 'sa-model-option';
        item.dataset.model = option.value;
        item.setAttribute('role', 'menuitemradio');
        item.textContent = shortTextModelLabel(option.value);
        item.insertAdjacentHTML('beforeend', icon('check', 15));
        group.append(item);
      }
      return group;
    });
    menu.replaceChildren(...groups);
    if (openSettings) {
      const settings = document.createElement('button');
      settings.type = 'button';
      settings.tabIndex = -1;
      settings.className = 'sa-model-settings';
      settings.setAttribute('role', 'menuitem');
      settings.textContent = t('模型与密钥','Models & keys');
      settings.insertAdjacentHTML('beforeend', icon('chevron-right', 14));
      menu.append(settings);
    }
    items = [...menu.querySelectorAll('button')];
    sync();
  }

  function place() {
    if (!isOpen()) return;
    const anchor = trigger.getBoundingClientRect();
    const dialog = trigger.closest('dialog')?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = Math.max(dialog?.left ?? 0, viewport?.offsetLeft ?? 0) + 10;
    const right = Math.min(dialog?.right ?? innerWidth, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth)) - 10;
    const top = Math.max(dialog?.top ?? 0, viewport?.offsetTop ?? 0) + 10;
    const bottom = Math.min(dialog?.bottom ?? innerHeight, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - 10;
    const spaceAbove = anchor.top - top - 7;
    const spaceBelow = bottom - anchor.bottom - 7;
    const above = spaceAbove > spaceBelow;
    const width = Math.min(256, right - left);
    menu.style.inlineSize = width + 'px';
    menu.style.left = Math.max(left, Math.min(anchor.left, right - width)) + 'px';
    menu.style.maxHeight = Math.min(454, Math.max(94, above ? spaceAbove : spaceBelow)) + 'px';
    menu.style.top = above ? 'auto' : anchor.bottom + 7 + 'px';
    menu.style.bottom = above ? innerHeight - anchor.top + 7 + 'px' : 'auto';
  }

  function open(last = false) {
    menu.showPopover();
    trigger.setAttribute('aria-expanded', 'true');
    place();
    const selected = menu.querySelector('[aria-checked=true]');
    (last ? items.at(-1) : selected ?? items[0])?.focus();
  }

  trigger.addEventListener('click', () => isOpen() ? close() : open());
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!isOpen()) open(event.key === 'ArrowUp');
  });
  menu.addEventListener('toggle', () => trigger.setAttribute('aria-expanded', String(isOpen())));
  menu.addEventListener('keydown', event => {
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close();
        trigger.focus();
        return;
      case 'Tab':
        close();
        return;
      case 'ArrowUp':
      case 'ArrowDown':
      case 'Home':
      case 'End': {
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : (index + items.length + (event.key === 'ArrowUp' ? -1 : 1)) % items.length;
        items[next]?.focus();
        break;
      }
    }
  });
  menu.addEventListener('click', event => {
    const item = event.target.closest('button');
    if (!item) return;
    close();
    if (item.dataset.model) {
      select.value = item.dataset.model;
      select.dispatchEvent(new Event('change'));
      trigger.focus();
    } else openSettings();
  });
  window.addEventListener('resize', place);

  return {element: container, setOptions, sync, close};
}
