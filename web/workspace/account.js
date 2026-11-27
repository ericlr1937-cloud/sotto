import {icon} from '../icons.js';

const storageKey = 'sotto.workspace.localAccount';
const accountKey = name => name.normalize('NFKC').toLowerCase();
const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 32 && name === name.trim();
const validAvatar = value => typeof value === 'string' && value.length < 110_000 && /^data:image\/jpeg;base64,[\w+/]+=*$/.test(value);

function readAccounts(window) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey));
    if (Array.isArray(saved?.profiles) && saved.profiles.every(validName)) return saved;
  } catch { /* Unavailable or unreadable storage opens in guest mode. */ }
  return {profiles: [], active: null};
}

function monogram(name) {
  return [...name.split(/\s+/, 2).map(word => [...word][0]).join('').toUpperCase()].slice(0, 2).join('');
}

async function makeAvatar(file, document, window) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error();
  const image = new window.Image();
  const source = window.URL.createObjectURL(file);
  try {
    image.src = source;
    await image.decode();
    const edge = Math.min(image.naturalHeight, image.naturalWidth);
    if (!edge) throw new Error();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f2f1f4';
    context.fillRect(0, 0, 128, 128);
    context.drawImage(image, (image.naturalWidth - edge) / 2, (image.naturalHeight - edge) / 2, edge, edge, 0, 0, 128, 128);
    return canvas.toDataURL('image/jpeg', .85);
  } finally {
    window.URL.revokeObjectURL(source);
  }
}

export function mountLocalAccount(root, t) {
  const document = root.ownerDocument;
  const window = document.defaultView;
  const events = new window.AbortController();
  const listener = {signal: events.signal};
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ws-account-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'ws-account-dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = '<span class="ws-account-avatar" aria-hidden="true"></span>' +
    '<span class="ws-account-label"></span><span class="ws-rail-tooltip" aria-hidden="true"></span>';
  const [avatar, label, tooltip] = trigger.children;
  tooltip.textContent = t('账户', 'Account');

  const dialog = document.createElement('dialog');
  dialog.className = 'ws-account-dialog';
  dialog.id = 'ws-account-dialog';
  dialog.setAttribute('aria-labelledby', 'ws-account-title');
  dialog.setAttribute('aria-describedby', 'ws-account-scope');
  dialog.innerHTML = `
    <header class="ws-account-heading">
      <h2 id="ws-account-title"></h2>
      <button type="button" class="ws-account-close" aria-label="${t('关闭', 'Close')}" autofocus>${icon('x', 19)}</button>
    </header>
    <p class="ws-account-scope" id="ws-account-scope">${t('演示账户保存在此浏览器，使用用户名即可登录。', 'Demo accounts stay in this browser. Sign in with your username.')}</p>
    <form class="ws-account-form" novalidate>
      <label for="ws-account-name">${t('用户名', 'Username')}</label>
      <input id="ws-account-name" name="username" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="32" required aria-describedby="ws-account-error">
      <button type="submit" class="ws-account-submit"></button>
      <button type="button" class="ws-account-switch"></button>
    </form>
    <div class="ws-account-profile" hidden>
      <div class="ws-account-identity"><span class="ws-account-avatar" aria-hidden="true"></span><strong></strong></div>
      <div class="ws-account-photo-actions">
        <input type="file" class="ws-account-file" accept="image/jpeg,image/png,image/webp" hidden>
        <button type="button" class="ws-account-pick">${t('更换头像', 'Change avatar')}</button>
        <button type="button" class="ws-account-remove" hidden>${t('移除头像', 'Remove avatar')}</button>
      </div>
      <button type="button" class="ws-account-signout">${t('退出登录', 'Sign out')}</button>
    </div>
    <p class="ws-account-error" id="ws-account-error" role="alert"></p>`;
  const heading = dialog.querySelector('h2');
  const close = dialog.querySelector('.ws-account-close');
  const form = dialog.querySelector('form');
  const input = form.elements.username;
  const submit = dialog.querySelector('.ws-account-submit');
  const switchMode = dialog.querySelector('.ws-account-switch');
  const profile = dialog.querySelector('.ws-account-profile');
  const profileAvatar = profile.querySelector('.ws-account-avatar');
  const profileName = profile.querySelector('strong');
  const avatarFile = profile.querySelector('.ws-account-file');
  const pickAvatar = profile.querySelector('.ws-account-pick');
  const removeAvatar = profile.querySelector('.ws-account-remove');
  const signout = dialog.querySelector('.ws-account-signout');
  const error = dialog.querySelector('.ws-account-error');
  const guestMark = document.createElement('span');
  guestMark.innerHTML = icon('user', 16);
  root.append(dialog);

  let saved = readAccounts(window);
  let registering = false;
  let avatarChange = 0;

  function avatarContent(name, photo) {
    if (!name) return guestMark;
    if (!validAvatar(photo)) return monogram(name);
    const image = document.createElement('img');
    image.src = photo;
    image.alt = '';
    return image;
  }

  function render() {
    const name = saved.profiles.find(candidate => accountKey(candidate) === saved.active);
    const photo = name ? saved.photos?.[saved.active] : null;
    trigger.toggleAttribute('data-signed-in', Boolean(name));
    trigger.setAttribute('aria-label', name ? t(`账户，已登录为 ${name}`, `Account, signed in as ${name}`) : t('账户，登录或注册', 'Account, sign in or register'));
    avatar.replaceChildren(avatarContent(name, photo));
    label.textContent = name || tooltip.textContent;
    form.hidden = Boolean(name);
    profile.hidden = !name;
    if (name) {
      heading.textContent = t('账户', 'Account');
      profileAvatar.replaceChildren(avatarContent(name, photo));
      profileName.textContent = name;
      removeAvatar.hidden = !validAvatar(photo);
    } else {
      heading.textContent = registering ? t('创建账户', 'Create an account') : t('登录', 'Sign in');
      submit.textContent = registering ? t('注册', 'Register') : t('登录', 'Sign in');
      switchMode.textContent = registering ? t('返回登录', 'Back to sign in') : t('创建账户', 'Create an account');
    }
  }

  function setError(message = '', invalid = false) {
    error.textContent = message;
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function commit(next) {
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch {
      setError(t('无法保存账户。请检查浏览器是否允许保存网站数据。', 'Could not save your account. Check that this browser allows site data.'));
      return;
    }
    saved = next;
    registering = false;
    form.reset();
    setError();
    render();
    close.focus();
  }

  trigger.addEventListener('click', () => {
    saved = readAccounts(window);
    registering = false;
    form.reset();
    setError();
    render();
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  }, listener);
  close.addEventListener('click', () => dialog.close(), listener);
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    trigger.setAttribute('aria-expanded', 'false');
    if (trigger.isConnected && !trigger.closest('dialog:not([open])')) trigger.focus({preventScroll: true});
  }, listener);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const {left, right, top, bottom} = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  }, listener);
  switchMode.addEventListener('click', () => {
    registering = !registering;
    setError();
    render();
    input.focus();
  }, listener);
  input.addEventListener('input', () => setError(), listener);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!validName(name)) {
      setError(t('输入 1 至 32 个字符作为用户名。', 'Enter a username between 1 and 32 characters.'), true);
      input.focus();
      return;
    }
    const current = readAccounts(window);
    const key = accountKey(name);
    const exists = current.profiles.some(candidate => accountKey(candidate) === key);
    if (registering === exists) {
      setError(registering ? t('这个用户名已注册，请登录。', 'This username is already registered. Sign in instead.') :
        t('找不到这个用户名，请先注册。', 'Username not found. Create an account first.'), true);
      input.focus();
      return;
    }
    commit({...current, profiles: registering ? [...current.profiles, name] : current.profiles, active: key});
  }, listener);
  pickAvatar.addEventListener('click', () => avatarFile.click(), listener);
  avatarFile.addEventListener('change', async () => {
    const file = avatarFile.files[0];
    const active = saved.active;
    avatarFile.value = '';
    if (!file || !active) return;
    const change = ++avatarChange;
    try {
      const photo = await makeAvatar(file, document, window);
      const current = readAccounts(window);
      if (change === avatarChange && current.active === active && !events.signal.aborted) {
        commit({...current, photos: {...current.photos, [active]: photo}});
      }
    } catch {
      if (change === avatarChange && saved.active === active) {
        setError(t('请选择 8 MB 以内的 JPEG、PNG 或 WebP 图片。', 'Choose a JPEG, PNG, or WebP image up to 8 MB.'));
      }
    }
  }, listener);
  removeAvatar.addEventListener('click', () => {
    const current = readAccounts(window);
    if (!current.active) return;
    avatarChange++;
    const photos = {...current.photos};
    delete photos[current.active];
    commit({...current, photos});
  }, listener);
  signout.addEventListener('click', () => commit({...readAccounts(window), active: null}), listener);
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    saved = readAccounts(window);
    render();
    if (dialog.open && !dialog.contains(document.activeElement)) close.focus();
  }, listener);
  render();

  return {trigger, destroy() {
    events.abort();
    if (dialog.open) dialog.close();
    dialog.remove();
    trigger.remove();
  }};
}
