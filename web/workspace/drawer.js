import {mountLocalAccount} from './account.js';

const icons = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

function iconMarkup(icon) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[icon]}</svg>`;
}

export function mountWorkspaceDrawer(root, translate) {
  const top = root.querySelector('.ws-top');
  const layout = root.querySelector('.ws-layout');
  const rail = layout.querySelector('.ws-rail');
  const document = root.ownerDocument;
  const window = document.defaultView;
  const t = translate || ((zh, en) => document.documentElement.lang.startsWith('en') ? en : zh);
  const compact = window.matchMedia('(max-width: 700px)');
  const events = new AbortController();
  const {signal} = events;
  const listener = {signal};

  function element(tag, className, label) {
    const item = document.createElement(tag);
    item.className = className;
    if (label) item.setAttribute('aria-label', label);
    return item;
  }

  const trigger = element('button', 'ws-drawer-toggle', t('打开导航', 'Open navigation'));
  trigger.type = 'button';
  trigger.innerHTML = iconMarkup('menu');
  root.setAttribute('data-workspace-drawer', '');
  const routeTips = [...rail.querySelectorAll('.ws-nav')].map(button => {
    const item = element('span', 'ws-rail-tooltip');
    item.setAttribute('aria-hidden', 'true');
    item.textContent = button.querySelector('span').textContent;
    button.append(item);
    return item;
  });

  const dialog = element('dialog', 'ws-drawer-dialog', t('导航', 'Navigation'));
  dialog.id = 'ws-primary-drawer';
  const header = element('div', 'ws-drawer-header');
  const heading = document.createElement('h2');
  heading.textContent = t('导航', 'Navigation');
  const close = element('button', 'ws-drawer-close', t('关闭导航', 'Close navigation'));
  close.type = 'button';
  close.autofocus = true;
  close.innerHTML = iconMarkup('close');
  header.append(heading, close);
  dialog.append(header);
  root.append(dialog);
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-haspopup', 'dialog');

  const account = mountLocalAccount(root, t);
  rail.querySelector('.ws-rail-footer').append(account.trigger);

  function syncTrigger() {
    trigger.setAttribute('aria-expanded', String(dialog.open));
  }

  function dismiss() {
    if (dialog.open) {
      dialog.close();
      if (compact.matches) trigger.focus({preventScroll: true});
    }
    syncTrigger();
  }

  function positionDrawer() {
    const focused = document.activeElement;
    const navHadFocus = focused === trigger || rail.contains(focused) || dialog.contains(focused);
    if (compact.matches) {
      top.prepend(trigger);
      dialog.append(rail);
      if (navHadFocus) trigger.focus({preventScroll: true});
    } else {
      dismiss();
      trigger.remove();
      layout.prepend(rail);
      if (navHadFocus) {
        const destination = rail.contains(focused) ? focused
          : rail.querySelector('[aria-current="page"]') || rail.querySelector('.ws-nav');
        destination.focus({preventScroll: true});
      }
    }
    syncTrigger();
  }

  trigger.addEventListener('click', () => {
    dialog.showModal();
    syncTrigger();
  }, listener);

  rail.addEventListener('pointerout', event => {
    if (event.target.closest('button') !== event.relatedTarget?.closest?.('button')) delete rail.dataset.tooltipDismissed;
  }, listener);
  rail.addEventListener('focusout', () => { delete rail.dataset.tooltipDismissed; }, listener);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (rail.matches(':hover') || rail.contains(document.activeElement))) {
      rail.dataset.tooltipDismissed = '';
    }
  }, listener);

  close.addEventListener('click', dismiss, listener);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  }, listener);
  dialog.addEventListener('close', syncTrigger, listener);
  dialog.addEventListener('click', event => {
    if (event.target.closest('.ws-nav[data-work^="view:"]')) {
      dismiss();
    } else if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss();
    }
  }, listener);
  compact.addEventListener('change', positionDrawer, listener);
  window.addEventListener('hashchange', dismiss, listener);
  positionDrawer();

  return () => {
    events.abort();
    account.destroy();
    dismiss();
    layout.prepend(rail);
    root.removeAttribute('data-workspace-drawer');
    routeTips.forEach(item => item.remove());
    trigger.remove();
    dialog.remove();
  };
}
