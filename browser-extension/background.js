const APP_ORIGIN = "http://127.0.0.1:8799";
const TEXT_LIMIT = 24000;
const CAPTURE_CHANNEL = "sotto-capture";
const pagePatterns = ["http://*/*", "https://*/*"];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "selection",
      title: "Sotto AI · 分析选中文字",
      contexts: ["selection"],
      documentUrlPatterns: pagePatterns,
    });
    chrome.contextMenus.create({
      id: "page",
      title: "Sotto AI · 总结当前网页",
      contexts: ["page", "selection"],
      documentUrlPatterns: pagePatterns,
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id != null && ["selection", "page"].includes(info.menuItemId)) {
    void capture(info, tab);
  }
});

chrome.action.onClicked.addListener(() => {
  void openArchive();
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab?.id == null || message?.channel !== CAPTURE_CHANNEL) return;
  if (!["submit", "get", "archive"].includes(message.action)) return;
  void handleOverlayAction(message).then(
    result => respond({ ok: true, ...result }),
    error => respond({ ok: false, error: error.message }),
  );
  return true;
});

async function capture(info, tab) {
  const kind = info.menuItemId;
  await badge(tab.id, "…", "#5f6368", "正在把内容交给 Sotto AI");
  try {
    if (kind === "selection" && info.editable) {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, frameIds: [info.frameId ?? 0] },
        func: isSensitiveInput,
      }).catch(() => []);
      if (results[0]?.result !== false) {
        await badge(tab.id, "!", "#a83a30", "无法从此输入框获取选中文字");
        return;
      }
    }

    const content = kind === "selection"
      ? {
          text: info.selectionText,
          title: tab.title,
          url: info.frameUrl || info.pageUrl || tab.url,
        }
      : await readTab(tab.id);
    const payload = captureSource({ ...content, kind });
    if (!payload.text) {
      await badge(tab.id, "!", "#a83a30", "无法读取网页正文或选中文字");
      return;
    }

    const shown = await showOverlay(tab.id, payload);
    if (shown) {
      await badge(tab.id, "", "#5f6368", "打开 Sotto AI 快照");
      return;
    }
    await captureRequest({ ...payload, inOverlay: false });
    await badge(tab.id, "✓", "#287157", "已把草稿交给 Sotto 悬浮球");
  } catch (error) {
    await badge(tab.id, "!", "#a83a30", error instanceof CaptureError ? error.message : "无法读取当前网页");
  }
}

async function showOverlay(tabId, payload) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["overlay.js"] });
    const reply = await chrome.tabs.sendMessage(tabId, { channel: CAPTURE_CHANNEL, action: "open", payload }, { frameId: 0 });
    return reply?.shown === true;
  } catch {
    return false;
  }
}

function captureSource(content) {
  const text = trimText(content.text, TEXT_LIMIT);
  return {
    kind: content.kind === "page" ? "page" : "selection",
    text,
    title: trimText(content.title, 300),
    url: sourceUrl(content.url),
    language: "zh",
    truncated: content.truncated === true || (typeof content.text === "string" && content.text.trim().length > text.length),
  };
}

class CaptureError extends Error {}

async function captureRequest(payload) {
  let response;
  try {
    response = await fetch(`${APP_ORIGIN}/api/ai/capture/browser`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sotto-Capture": "browser" },
      body: JSON.stringify(payload),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw new CaptureError("无法连接 Sotto，请确认本机服务已启动");
  }
  if (!response.ok) {
    throw new CaptureError(response.status === 429 ? "Sotto AI 正忙，请稍后再试" : "Sotto 没有接收这次快照，请重试");
  }
  const data = await response.json().catch(() => null);
  if (!data?.capture?.id) throw new CaptureError("Sotto 没有返回快照");
  return data.capture;
}

async function handleOverlayAction(message) {
  const id = trimText(message.id, 120);
  if (message.action === "archive") {
    await openArchive(id);
    return {};
  }
  if (message.action === "get" && id) {
    return { capture: await captureRequest({ action: "get", id }) };
  }
  const instruction = trimText(message.instruction, 1000);
  if (message.action !== "submit") throw new CaptureError("无法处理这次快照操作");
  const source = captureSource(message.payload ?? {});
  if (!source.text) throw new CaptureError("没有可以分析的正文");
  const draftId = id || (await captureRequest({ ...source, inOverlay: true })).id;
  try {
    const sourceUpdate = id ? { text: source.text, truncated: source.truncated } : {};
    return { capture: await captureRequest({ action: "run", id: draftId, instruction, ...sourceUpdate }) };
  } catch (error) {
    // Keep the same draft available if a busy service declines the model request.
    return { capture: { id: draftId, status: "verify", error: error.message } };
  }
}

async function openArchive(id = "") {
  const url = new URL(`${APP_ORIGIN}/?lang=zh#assistant-captures`);
  if (id) url.searchParams.set("capture", id);
  await chrome.tabs.create({ url: url.href });
}

function trimText(value, limit) {
  const trimmed = (typeof value === "string" ? value : "").trim();
  return trimmed.length <= limit
    ? trimmed
    : Array.from(trimmed.slice(0, limit * 2)).slice(0, limit).join("");
}

function sourceUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol)
      ? (url.origin + url.pathname).slice(0, 2048)
      : "";
  } catch {
    return "";
  }
}

function isSensitiveInput() {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return Boolean(element?.matches("input[type='password'], [autocomplete~='one-time-code']"));
}

async function readTab(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: readPage,
    args: [TEXT_LIMIT],
  });
  return results[0]?.result;
}

function readPage(limit) {
  const omitted = [
    "script", "style", "template", "noscript", "svg", "canvas", "nav", "aside", "footer",
    "form", "dialog", "button", "input", "select", "textarea", "[contenteditable]:not([contenteditable=false])",
    "[hidden]", "[inert]", "[aria-hidden=true]", "[role=navigation]", "[role=banner]",
    "[role=dialog]", "[role=menu]", "[role=menubar]", "[role=toolbar]", "details:not([open])",
  ].join(",");
  const blocks = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,td,th,dt,dd,div,section,main,article";
  const visibility = new WeakMap();

  function readable(element) {
    if (!element) return true;
    if (visibility.has(element)) return visibility.get(element);
    let visible = false;
    if (!element.matches(omitted) && readable(element.parentElement)) {
      const style = getComputedStyle(element);
      visible = style.display !== "none" && !["hidden", "collapse"].includes(style.visibility)
        && style.contentVisibility !== "hidden" && style.opacity !== "0";
    }
    visibility.set(element, visible);
    return visible;
  }

  function collect(root) {
    if (!root || !readable(root)) return { text: "", truncated: false };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          return readable(node) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    let text = "";
    let lastBlock = null;
    let node = walker.nextNode();
    while (node && text.length < limit) {
      const block = node.parentElement.closest(blocks);
      const value = node.nodeValue.replace(/\s+/g, " ");
      const separator = block === lastBlock ? "" : "\n";
      text += (text ? separator : "") + value.slice(0, limit + 1 - text.length);
      lastBlock = block;
      node = walker.nextNode();
    }
    return {
      text: text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "").replace(/ *\n */g, "\n").trim(),
      truncated: text.length > limit || node != null,
    };
  }

  const main = document.querySelector("main, [role=main]") || document.querySelector("article");
  const article = collect(main);
  return {
    ...(article.text.length >= 150 ? article : collect(document.body)),
    title: document.title,
    url: location.href,
  };
}

async function badge(tabId, text, color, title) {
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text }),
    chrome.action.setBadgeBackgroundColor({ tabId, color }),
    chrome.action.setTitle({ tabId, title }),
  ]);
}
