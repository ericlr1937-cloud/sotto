const key = 'sotto.workspace.language';
const preferred = new URLSearchParams(location.search).get('lang');
let saved;
try { saved = localStorage.getItem(key); } catch {}
export const language = ['en','zh'].includes(preferred) ? preferred : saved === 'en' ? 'en' : 'zh';
export const isEnglish = language === 'en';
export const locale = isEnglish ? 'en-US' : 'zh-CN';
export const brand = 'Sotto';
export const t = (zh, en) => isEnglish ? en : zh;
export const peopleNames = t(['林悦','陈默','苏禾'], ['Lin Yue','Chen Mo','Su He']);
document.documentElement.lang = locale;
try { localStorage.setItem(key, language); } catch {}

export function switchLanguage(next) {
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.assign(url);
}
