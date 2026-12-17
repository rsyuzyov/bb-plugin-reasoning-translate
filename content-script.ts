import type { TranslationResult } from "./contract";
import { resolveSystemLanguage } from "./languages";

const STYLE_ID = "bb-reasoning-translate-style";
const TOOLBAR_ATTR = "data-bb-reasoning-translate-toolbar";
const TRANSLATION_ATTR = "data-bb-reasoning-translation";
const RPC_TIMEOUT_MS = 120_000;
const DETAIL_SELECTOR = "div.max-h-80.overflow-auto.border-l";

interface ReasoningState {
  detail: HTMLElement;
  toolbar: HTMLElement;
  button: HTMLButtonElement;
  status: HTMLSpanElement;
  translationElement: HTMLElement | null;
  translation: string | null;
  translated: boolean;
  loading: boolean;
  request: AbortController | null;
  originalDetailDisplay: string;
}

function createStyleElement(): HTMLStyleElement {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .bb-reasoning-translate-toolbar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      min-height: 18px;
      margin: 0 0 4px 0;
    }
    .bb-reasoning-translate-button {
      appearance: none;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--muted-foreground, currentColor);
      font: inherit;
      font-size: 11px;
      line-height: 16px;
      text-decoration: underline;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .bb-reasoning-translate-button:hover:not(:disabled) {
      color: var(--foreground, currentColor);
    }
    .bb-reasoning-translate-button:focus-visible {
      outline: 1px solid var(--ring, currentColor);
      outline-offset: 2px;
      border-radius: 2px;
    }
    .bb-reasoning-translate-button:disabled {
      cursor: default;
      opacity: 0.6;
      text-decoration: none;
    }
    .bb-reasoning-translate-error {
      max-width: 60ch;
      overflow: hidden;
      color: var(--destructive, #d33);
      font-size: 11px;
      line-height: 16px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;
  return style;
}

export function isReasoningDetailElement(
  element: Element,
): element is HTMLElement {
  if (!(element instanceof HTMLElement) || element.tagName !== "DIV") {
    return false;
  }
  if (element.hasAttribute(TRANSLATION_ATTR)) return false;
  const classList = element.classList;
  if (
    !classList.contains("max-h-80") ||
    !classList.contains("overflow-auto") ||
    !classList.contains("border-l")
  ) {
    return false;
  }
  return (
    element.closest('[data-timeline-row-id*=":op:reasoning:"]') !== null ||
    element.querySelector("[data-markdown-preview]") !== null ||
    (classList.contains("whitespace-pre-wrap") &&
      classList.contains("text-muted-foreground"))
  );
}

export function extractThreadId(detail: HTMLElement): string | null {
  const row = detail.closest<HTMLElement>("[data-timeline-row-id]");
  const rowId = row?.getAttribute("data-timeline-row-id") ?? "";
  const marker = ":op:reasoning:";
  const markerIndex = rowId.indexOf(marker);
  if (markerIndex > 0) {
    return rowId.slice(0, markerIndex);
  }
  const match = /\/threads\/([^/?#]+)/u.exec(window.location.pathname);
  if (match === null) return null;
  const raw = match[1];
  if (raw === undefined || raw.length === 0) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function rpcErrorMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const error = Reflect.get(body, "error");
  if (typeof error !== "object" || error === null) return null;
  const message = Reflect.get(error, "message");
  return typeof message === "string" && message.length > 0 ? message : null;
}

function parseTranslationResult(body: unknown): TranslationResult | null {
  if (typeof body !== "object" || body === null) return null;
  if (Reflect.get(body, "ok") !== true) return null;
  const result = Reflect.get(body, "result");
  if (typeof result !== "object" || result === null) return null;
  const translation = Reflect.get(result, "translation");
  const model = Reflect.get(result, "model");
  const language = Reflect.get(result, "language");
  const cached = Reflect.get(result, "cached");
  if (
    typeof translation !== "string" ||
    typeof model !== "string" ||
    typeof language !== "string" ||
    typeof cached !== "boolean"
  ) {
    return null;
  }
  return { translation, model, language, cached };
}

async function callTranslateRpc(
  pluginId: string,
  input: { text: string; threadId: string; systemLanguage: string },
  signal: AbortSignal,
): Promise<TranslationResult> {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromOuter = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", abortFromOuter, { once: true });
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, RPC_TIMEOUT_MS);
  try {
    const response = await fetch(
      `/api/v1/plugins/${encodeURIComponent(pluginId)}/rpc/translate`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
      },
    );
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        rpcErrorMessage(body) ??
          `Translation request failed (HTTP ${response.status}).`,
      );
    }
    const result = parseTranslationResult(body);
    if (result === null) {
      throw new Error(rpcErrorMessage(body) ?? "Translation failed.");
    }
    return result;
  } catch (error) {
    if (timedOut) throw new Error("Translation request timed out.");
    if (signal.aborted) throw new Error("Translation was cancelled.");
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abortFromOuter);
  }
}

function updateStatus(state: ReasoningState, message: string | null): void {
  if (message === null) {
    state.status.hidden = true;
    state.status.textContent = "";
    state.status.removeAttribute("title");
    return;
  }
  state.status.hidden = false;
  state.status.textContent = message;
  state.status.title = message;
}

function ensureTranslationElement(state: ReasoningState): HTMLElement {
  if (
    state.translationElement !== null &&
    state.translationElement.isConnected
  ) {
    return state.translationElement;
  }
  const translationElement = document.createElement("div");
  translationElement.setAttribute(TRANSLATION_ATTR, "");
  translationElement.className = state.detail.className;
  state.detail.parentElement?.insertBefore(
    translationElement,
    state.detail.nextSibling,
  );
  state.translationElement = translationElement;
  return translationElement;
}

function showSource(state: ReasoningState): void {
  state.translated = false;
  state.detail.style.display = state.originalDetailDisplay;
  if (state.translationElement !== null) {
    state.translationElement.style.display = "none";
  }
  state.button.textContent = "translate";
  state.button.disabled = false;
  state.button.removeAttribute("title");
  updateStatus(state, null);
}

function detailSourceText(detail: HTMLElement): string {
  const innerText =
    typeof detail.innerText === "string" ? detail.innerText : "";
  const text =
    innerText.trim().length > 0 ? innerText : (detail.textContent ?? "");
  return text.trim();
}

function showTranslation(state: ReasoningState): void {
  if (state.translation === null) return;
  const translationElement = ensureTranslationElement(state);
  translationElement.className = state.detail.className;
  translationElement.textContent = "";
  const markdownPreview = state.detail.querySelector(
    "[data-markdown-preview]",
  );
  if (markdownPreview instanceof HTMLElement) {
    const rendered = document.createElement("div");
    rendered.setAttribute("data-markdown-preview", "");
    rendered.className = markdownPreview.className;
    rendered.style.whiteSpace = "pre-wrap";
    rendered.textContent = state.translation;
    translationElement.append(rendered);
  } else {
    translationElement.textContent = state.translation;
  }
  translationElement.style.display = "";
  state.detail.style.display = "none";
  state.translated = true;
  state.button.textContent = "source";
  state.button.disabled = false;
  updateStatus(state, null);
}

function teardownState(detail: HTMLElement, state: ReasoningState): void {
  state.request?.abort();
  state.request = null;
  if (detail.style.getPropertyValue("display") === "none") {
    detail.style.display = state.originalDetailDisplay;
  }
  state.toolbar.remove();
  state.translationElement?.remove();
  state.translationElement = null;
}

async function handleClick(
  state: ReasoningState,
  pluginId: string,
  signal: AbortSignal,
): Promise<void> {
  if (state.loading) return;
  if (state.translated) {
    showSource(state);
    return;
  }
  const sourceText = detailSourceText(state.detail);
  if (sourceText.length === 0) return;
  const threadId = extractThreadId(state.detail);
  if (threadId === null) {
    updateStatus(state, "Could not determine the current thread.");
    return;
  }
  state.loading = true;
  updateStatus(state, null);
  state.button.disabled = true;
  state.button.textContent = "translating…";
  const request = new AbortController();
  state.request = request;
  const abortFromOuter = () => request.abort();
  if (signal.aborted) request.abort();
  else signal.addEventListener("abort", abortFromOuter, { once: true });
  try {
    const result = await callTranslateRpc(
      pluginId,
      { text: sourceText, threadId, systemLanguage: resolveSystemLanguage() },
      request.signal,
    );
    if (signal.aborted || !state.detail.isConnected) return;
    state.translation = result.translation;
    state.loading = false;
    state.request = null;
    state.button.disabled = false;
    showTranslation(state);
    state.button.title = `Translated into ${result.language} with ${result.model}`;
  } catch (error) {
    if (signal.aborted || request.signal.aborted) return;
    if (!state.detail.isConnected) return;
    state.loading = false;
    state.request = null;
    state.button.disabled = false;
    state.button.textContent = "translate";
    updateStatus(
      state,
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    signal.removeEventListener("abort", abortFromOuter);
    if (state.request === request) state.request = null;
  }
}

export function mountReasoningTranslateContentScript(options: {
  pluginId: string;
  signal: AbortSignal;
}): () => void {
  const { pluginId, signal } = options;
  const states = new Map<HTMLElement, ReasoningState>();
  const styleElement = createStyleElement();
  document.head.append(styleElement);
  let scanTimer: number | null = null;

  function attachToDetail(detail: HTMLElement): ReasoningState | null {
    const parent = detail.parentElement;
    if (parent === null) return null;
    const toolbar = document.createElement("div");
    toolbar.setAttribute(TOOLBAR_ATTR, "");
    toolbar.className = "bb-reasoning-translate-toolbar";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bb-reasoning-translate-button";
    button.setAttribute("data-bb-reasoning-translate-button", "");
    button.textContent = "translate";
    const status = document.createElement("span");
    status.className = "bb-reasoning-translate-error";
    status.hidden = true;
    toolbar.append(button, status);
    parent.insertBefore(toolbar, detail);
    const state: ReasoningState = {
      detail,
      toolbar,
      button,
      status,
      translationElement: null,
      translation: null,
      translated: false,
      loading: false,
      request: null,
      originalDetailDisplay: detail.style.display,
    };
    button.addEventListener("click", () => {
      void handleClick(state, pluginId, signal);
    });
    return state;
  }

  function scan(): void {
    if (signal.aborted) return;
    for (const [detail, state] of states) {
      if (!detail.isConnected) {
        teardownState(detail, state);
        states.delete(detail);
        continue;
      }
      if (!state.toolbar.isConnected) {
        const parent = detail.parentElement;
        if (parent === null) {
          teardownState(detail, state);
          states.delete(detail);
          continue;
        }
        parent.insertBefore(state.toolbar, detail);
      }
    }
    for (const element of document.querySelectorAll(DETAIL_SELECTOR)) {
      if (!isReasoningDetailElement(element) || states.has(element)) continue;
      const state = attachToDetail(element);
      if (state !== null) states.set(element, state);
    }
  }

  function scheduleScan(): void {
    if (signal.aborted || scanTimer !== null) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scan();
    }, 0);
  }

  const observer = new MutationObserver(() => scheduleScan());
  const observeRoot = document.body ?? document.documentElement;
  if (observeRoot !== null) {
    observer.observe(observeRoot, { childList: true, subtree: true });
  }
  scan();

  const onAbort = () => cleanup();
  signal.addEventListener("abort", onAbort, { once: true });

  function cleanup(): void {
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
      scanTimer = null;
    }
    observer.disconnect();
    signal.removeEventListener("abort", onAbort);
    for (const [detail, state] of states) {
      teardownState(detail, state);
    }
    states.clear();
    styleElement.remove();
  }

  return cleanup;
}
