(() => {
  if (globalThis.sottoCapturePanelInstalled) return;
  globalThis.sottoCapturePanelInstalled = true;

  const channel = "sotto-capture";
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host {
      all: initial;
      --surface: #fdfcfd;
      --control: #f2f0f4;
      --ink: #24202a;
      --muted: #6b6574;
      --rule: #e4dfe8;
      --action: #392e45;
      --result-color: #554368;
      position: fixed;
      inset: auto 12px 12px auto;
      box-sizing: border-box;
      width: min(372px, calc(100vw - 24px));
      max-height: calc(100dvh - 24px);
      margin: 0;
      padding: 0;
      overflow: auto;
      overscroll-behavior: contain;
      border: 1px solid var(--rule);
      border-radius: 22px;
      background: var(--surface);
      color: var(--ink);
      box-shadow: 0 22px 72px #24162f33, 0 4px 16px #1e112519;
      font: 14px/1.48 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --surface: #28242e;
        --control: #35303d;
        --ink: #f4f0f7;
        --muted: #bab1c4;
        --rule: #443c4d;
        --action: #6d5684;
        --result-color: #cdbce2;
        color-scheme: dark;
      }
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    :is(button, textarea, summary):focus-visible { outline: 2px solid var(--result-color); outline-offset: 2px; }
    button, textarea { font: inherit; }
    .head {
      display: flex; align-items: center; gap: 9px; min-height: 51px;
      padding: 7px 11px 7px 15px; border-bottom: 1px solid var(--rule);
    }
    .orb {
      display: block; flex: 0 0 21px; height: 21px; border-radius: 50%;
      background: radial-gradient(circle at 29% 17%, #fff 0, #fff8 16%, transparent 45%),
        radial-gradient(ellipse at 22% 79%, #eeb7e1, transparent 60%),
        radial-gradient(ellipse at 77% 66%, #9dcbd8, transparent 70%), #9881bd;
      box-shadow: inset 0 -2px 5px #37286366, 0 2px 5px #3323413b;
    }
    h2 { flex: 1; margin: 0; font-size: 16px; font-weight: 720; }
    .close { width: 34px; height: 34px; padding: 0; border: 0; border-radius: 50%; color: inherit;
      background: transparent; cursor: pointer; font-size: 22px; line-height: 1; }
    .close:hover, .archive:hover { background: var(--control); }
    .body { display: grid; gap: 10px; padding: 12px 15px 14px; }
    .source { display: flex; align-items: center; gap: 7px; min-width: 0; color: var(--muted); font-size: 12px; }
    .chip { flex: none; padding: 2px 6px; border-radius: 6px; background: var(--control); color: var(--ink); font-weight: 600; }
    .source-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .preview, .result { margin: 0; padding: 9px 10px; overflow: auto; white-space: pre-wrap;
      overflow-wrap: anywhere; border-radius: 9px; background: var(--control); }
    .preview { max-height: 72px; color: var(--muted); font-size: 12px; }
    .original { min-width: 0; }
    .original summary { cursor: pointer; }
    .original summary::marker { color: var(--result-color); }
    .field { display: grid; gap: 4px; color: var(--muted); font-size: 12px; }
    .original .field { margin-top: 7px; }
    .field textarea { font-size: 14px; }
    .result { max-height: 210px; }
    .composer { display: grid; gap: 9px; margin: 0; }
    textarea {
      display: block; width: 100%; min-height: 66px; max-height: 150px; padding: 8px 9px;
      resize: vertical; border: 1px solid var(--rule); border-radius: 9px;
      background: var(--surface); color: var(--ink);
    }
    .foot { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 7px; }
    .hint, .status { color: var(--muted); font-size: 12px; }
    .hint { flex: 1; }
    .status { margin: 0; overflow-wrap: anywhere; }
    .status:empty { display: none; }
    .status[data-working]::before {
      display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%;
      background: var(--result-color); content: ""; vertical-align: 1px;
    }
    .submit, .archive {
      min-height: 34px; padding: 5px 11px; border: 1px solid var(--rule);
      border-radius: 9px; background: var(--surface); color: var(--ink); cursor: pointer; font-size: 13px;
    }
    .submit { border-color: var(--action); background: var(--action); color: white; font-weight: 620; }
    .submit:disabled { cursor: progress; opacity: .62; }
    @media (prefers-reduced-motion: no-preference) {
      :host(:popover-open) { animation: enter 160ms ease-out; }
      @keyframes enter { from { opacity: 0; transform: translateY(5px); } }
    }
  `);

  let active;

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.channel !== channel || message.action !== "open") return;
    try {
      openPanel(message.payload);
      respond({ shown: true });
    } catch {
      if (active) closePanel(active);
      respond({ shown: false });
    }
  });

  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  }

  function pageRange(kind) {
    if (kind !== "selection") return null;
    const selection = window.getSelection();
    return selection?.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
  }

  function selectionAnchor(kind, range) {
    if (kind !== "selection") return null;
    const rect = range?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) return rect;
    const field = document.activeElement;
    return field?.matches("textarea, input, [contenteditable]") ? field.getBoundingClientRect() : null;
  }

  function openPanel(payload) {
    if (active) closePanel(active);
    const selection = pageRange(payload.kind);
    const anchor = selectionAnchor(payload.kind, selection);
    const previousFocus = document.activeElement;
    const host = element("sotto-capture-card");
    host.popover = "manual";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.adoptedStyleSheets = [styles];

    const dialog = element("section");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", "Sotto AI 快照");
    const head = element("header", "head");
    const orb = element("span", "orb");
    orb.setAttribute("aria-hidden", "true");
    const close = element("button", "close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "关闭");
    head.append(orb, element("h2", "", "Sotto AI"), close);

    const body = element("div", "body");
    const source = element("div", "source");
    const isPage = payload.kind === "page";
    source.append(
      element("span", "chip", isPage ? "当前网页" : "所选文字"),
      element("span", "source-title", payload.title),
    );
    const original = element("details", "original");
    const preview = element("summary", "preview");
    preview.setAttribute("aria-label", "编辑原文");
    const sourceEditor = element("textarea");
    sourceEditor.value = payload.text;
    sourceEditor.maxLength = 24000;
    sourceEditor.rows = 3;
    const sourceField = element("label", "field");
    sourceField.append(element("span", "", "原文"), sourceEditor);
    const showExcerpt = () => {
      const text = sourceEditor.value.trim();
      preview.textContent = text ? text.slice(0, 250).trimEnd() + (text.length > 250 ? "…" : "") : "编辑原文";
    };
    showExcerpt();
    sourceEditor.addEventListener("input", showExcerpt);
    original.append(preview, sourceField);
    const form = element("form", "composer");
    const question = element("textarea");
    question.setAttribute("aria-label", "向 Sotto AI 提问");
    question.placeholder = "想问什么？";
    question.value = isPage ? "总结这个网页，列出重点。" : "解释这段文字，提取要点。";
    question.maxLength = 1000;
    const questionField = element("label", "field");
    questionField.append(element("span", "", "交给 AI 的指令（选填）"), question);
    const formFoot = element("div", "foot");
    const submit = element("button", "submit", "发送");
    submit.type = "submit";
    formFoot.append(element("span", "hint", "本机模型"), submit);
    form.append(questionField, formFoot);

    const status = element("p", "status");
    status.setAttribute("role", "status");
    const result = element("div", "result");
    result.hidden = true;
    result.tabIndex = 0;
    const archiveRow = element("div", "foot");
    archiveRow.hidden = true;
    const archive = element("button", "archive", "查看快照");
    archive.type = "button";
    archiveRow.append(archive);
    body.append(source, original, form, status, result, archiveRow);
    dialog.append(head, body);
    shadow.append(dialog);
    const state = {
      host, payload, previousFocus, selection, original, sourceEditor, form, question, submit, status,
      result, archiveRow, id: "", running: false, poll: 0,
      reposition: () => positionPanel(host, anchor),
    };
    active = state;
    document.documentElement.append(host);
    host.showPopover();
    state.reposition();
    state.observer = new ResizeObserver(state.reposition);
    state.observer.observe(host);
    window.addEventListener("resize", state.reposition);
    question.focus({ preventScroll: true });
    question.select();
    close.addEventListener("click", () => closePanel(state));
    archive.addEventListener("click", () => {
      void chrome.runtime.sendMessage({ channel, action: "archive", id: state.id });
    });
    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePanel(state);
      } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      void submitQuestion(state);
    });
  }

  function positionPanel(host, anchor) {
    if (!anchor || !host.isConnected) return;
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    const left = Math.max(12, Math.min(anchor.left, innerWidth - width - 12));
    const below = anchor.bottom + 10;
    const top = below + height <= innerHeight - 12 ? below : anchor.top - 10 - height;
    host.style.inset = `${Math.max(12, Math.min(top, innerHeight - height - 12))}px auto auto ${left}px`;
  }

  function closePanel(state) {
    clearTimeout(state.poll);
    state.observer?.disconnect();
    window.removeEventListener("resize", state.reposition);
    const restoreFocus = document.activeElement === state.host;
    state.host.remove();
    if (restoreFocus && state.previousFocus?.isConnected) state.previousFocus.focus({ preventScroll: true });
    if (restoreFocus && state.selection?.startContainer.isConnected && state.selection.endContainer.isConnected) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(state.selection);
    }
    if (active === state) active = null;
  }

  function working(state, enabled) {
    state.running = enabled;
    state.question.readOnly = enabled;
    state.sourceEditor.readOnly = enabled;
    state.submit.disabled = enabled;
    state.status.toggleAttribute("data-working", enabled);
  }

  function setError(state, error) {
    working(state, false);
    state.status.textContent = error;
    state.archiveRow.hidden = !state.id;
  }

  async function submitQuestion(state) {
    const instruction = state.question.value.trim();
    if (state.running || active !== state) return;
    const text = state.sourceEditor.value.trim();
    if (!text) {
      setError(state, "请先输入要分析的原文。");
      state.original.open = true;
      state.sourceEditor.focus({ preventScroll: true });
      return;
    }
    working(state, true);
    state.status.textContent = "正在交给本机模型…";
    let response;
    try {
      response = await chrome.runtime.sendMessage({
        channel, action: "submit", id: state.id, instruction, payload: { ...state.payload, text },
      });
    } catch {
      response = null;
    }
    if (active !== state) return;
    if (!response?.ok || !response.capture) {
      setError(state, response?.error || "无法连接 Sotto，请重试");
      return;
    }
    showProgress(state, response.capture, Date.now() + 180000);
  }

  function showProgress(state, capture, deadline, requestError = "") {
    if (active !== state) return;
    state.id = capture.id;
    if (capture.status === "done") {
      working(state, false);
      state.form.hidden = true;
      state.original.hidden = true;
      state.result.textContent = capture.summary;
      state.result.hidden = false;
      state.archiveRow.hidden = false;
      state.status.textContent = capture.truncated ? "快照已保存 · 原文较长，已截取" : "快照已保存";
      state.result.focus({ preventScroll: true });
      return;
    }
    if (capture.status === "error") {
      state.original.hidden = true;
      setError(state, capture.error === "capture_local_model_required"
        ? "启动本机模型后可以重试。"
        : "本机模型暂时没有完成，请重试。");
      return;
    }
    if (capture.status === "draft") {
      setError(state, requestError || "本机模型没有收到请求，请重试。");
      return;
    }
    if (Date.now() >= deadline) {
      state.status.textContent = "仍在处理，可在 Sotto 查看进度。";
      state.status.removeAttribute("data-working");
      state.archiveRow.hidden = false;
      return;
    }
    state.status.textContent = capture.status === "queued" ? "等候本机模型…" : "正在分析…";
    state.poll = setTimeout(async () => {
      let response;
      try {
        response = await chrome.runtime.sendMessage({ channel, action: "get", id: state.id });
      } catch {
        response = null;
      }
      showProgress(state, response?.capture || capture, deadline,
        requestError || (capture.status === "verify" ? capture.error : ""));
    }, 1300);
  }
})();
