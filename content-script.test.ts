// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractThreadId,
  isReasoningDetailElement,
  mountReasoningTranslateContentScript,
} from "./content-script";
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";

const DETAIL_CLASS =
  "max-h-80 overflow-auto ms-1.5 border-l border-border-seam pl-3";
const MARKDOWN_CLASS =
  "max-w-none break-words text-sm leading-relaxed [&_[id]]:scroll-mt-12 text-muted-foreground";

function createReasoningDetail(text: string): HTMLElement {
  const detail = document.createElement("div");
  detail.className = DETAIL_CLASS;
  const preview = document.createElement("div");
  preview.setAttribute("data-markdown-preview", "");
  preview.className = MARKDOWN_CLASS;
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  preview.append(paragraph);
  detail.append(preview);
  return detail;
}

function setupReasoningRow(threadId: string, text: string): HTMLElement {
  document.body.innerHTML = "";
  const row = document.createElement("div");
  row.setAttribute("data-timeline-row-id", `${threadId}:op:reasoning:key-1`);
  const body = document.createElement("div");
  body.className = "px-2 pb-1 pt-0";
  const detail = createReasoningDetail(text);
  body.append(detail);
  row.append(body);
  document.body.append(row);
  return detail;
}

function stubTranslateFetch(translations: string[], language = "Russian") {
  let index = 0;
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as {
      text: string;
      threadId: string;
      systemLanguage: string;
    };
    const translation = translations[Math.min(index, translations.length - 1)];
    index += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        result: {
          translation: translation ?? request.text,
          model: "model-y",
          language,
          cached: false,
        },
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window.navigator, "language");
  window.history.replaceState({}, "", "/");
});

describe("reasoning translate content script", () => {
  it("is registered by the plugin app", async () => {
    const app = await loadPluginApp(() => import("./app"));
    expect(app.contentScripts.map((script) => script.id)).toEqual([
      "reasoning-translate",
    ]);
    expect(app.settingsSections).toHaveLength(1);
  });

  it("detects reasoning detail elements and extracts the thread id from a row", () => {
    const detail = setupReasoningRow("thr_source", "Original reasoning");
    expect(isReasoningDetailElement(detail)).toBe(true);
    expect(extractThreadId(detail)).toBe("thr_source");
  });

  it("translates on click, toggles between source and translation, and sends the system language", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "ru-RU",
    });
    const detail = setupReasoningRow("thr_source", "Original reasoning");
    const fetchMock = stubTranslateFetch(["Переведённые размышления"]);
    const controller = new AbortController();
    const dispose = mountReasoningTranslateContentScript({
      pluginId: "reasoning-translate",
      signal: controller.signal,
    });
    const button = document.querySelector<HTMLButtonElement>(
      "[data-bb-reasoning-translate-button]",
    );
    expect(button).not.toBeNull();
    if (button === null) return;
    expect(button.textContent).toBe("translate");

    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("source");
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "/api/v1/plugins/reasoning-translate/rpc/translate",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      text: "Original reasoning",
      threadId: "thr_source",
      systemLanguage: "ru-RU",
    });
    expect(button.title).toBe("Translated into Russian with model-y");
    expect(detail.style.display).toBe("none");
    const translationElement = document.querySelector<HTMLElement>(
      "[data-bb-reasoning-translation]",
    );
    expect(translationElement?.textContent).toBe(
      "Переведённые размышления",
    );
    expect(translationElement?.className).toBe(DETAIL_CLASS);
    expect(
      translationElement?.querySelector("[data-markdown-preview]")
        ?.className,
    ).toBe(MARKDOWN_CLASS);

    button.click();
    expect(button.textContent).toBe("translate");
    expect(detail.style.display).toBe("");
    expect(translationElement?.style.display).toBe("none");

    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("source");
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(translationElement?.style.display).toBe("");

    dispose();
    expect(
      document.querySelector("[data-bb-reasoning-translate-toolbar]"),
    ).toBeNull();
    expect(
      document.querySelector("[data-bb-reasoning-translation]"),
    ).toBeNull();
    expect(detail.style.display).toBe("");
  });

  it("re-translates when the source text changed while translated", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "ru-RU",
    });
    const detail = setupReasoningRow("thr_source", "First version");
    const fetchMock = stubTranslateFetch(["Первая версия", "Вторая версия"]);
    const controller = new AbortController();
    const dispose = mountReasoningTranslateContentScript({
      pluginId: "reasoning-translate",
      signal: controller.signal,
    });
    const button = document.querySelector<HTMLButtonElement>(
      "[data-bb-reasoning-translate-button]",
    );
    if (button === null) throw new Error("translate button was not added");

    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("source");
    });
    const previewText = detail.querySelector("p");
    if (previewText === null) throw new Error("missing reasoning paragraph");
    previewText.textContent = "Second version";
    expect(
      document.querySelector("[data-bb-reasoning-translation]")?.textContent,
    ).toBe("Первая версия");

    button.click();
    expect(button.textContent).toBe("translate");
    expect(detail.textContent).toBe("Second version");

    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("source");
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      document.querySelector("[data-bb-reasoning-translation]")?.textContent,
    ).toBe("Вторая версия");
    dispose();
  });

  it("uses the route thread id for a live reasoning indicator without a row", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "ru-RU",
    });
    window.history.replaceState({}, "", "/threads/thr_live");
    document.body.innerHTML = "";
    const detail = createReasoningDetail("Live thought");
    document.body.append(detail);
    const fetchMock = stubTranslateFetch(["Живая мысль"]);
    const controller = new AbortController();
    const dispose = mountReasoningTranslateContentScript({
      pluginId: "reasoning-translate",
      signal: controller.signal,
    });
    const button = document.querySelector<HTMLButtonElement>(
      "[data-bb-reasoning-translate-button]",
    );
    if (button === null) throw new Error("translate button was not added");
    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("source");
    });
    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
    ).toEqual({
      text: "Live thought",
      threadId: "thr_live",
      systemLanguage: "ru-RU",
    });
    dispose();
  });

  it("shows an error and restores the translate label when the request fails", async () => {
    const detail = setupReasoningRow("thr_source", "Broken thought");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => ({
          ok: false,
          error: { code: "unavailable", message: "No model available" },
        }),
      })),
    );
    const controller = new AbortController();
    const dispose = mountReasoningTranslateContentScript({
      pluginId: "reasoning-translate",
      signal: controller.signal,
    });
    const button = document.querySelector<HTMLButtonElement>(
      "[data-bb-reasoning-translate-button]",
    );
    if (button === null) throw new Error("translate button was not added");
    button.click();
    await vi.waitFor(() => {
      expect(button.textContent).toBe("translate");
    });
    expect(
      document.querySelector(".bb-reasoning-translate-error")?.textContent,
    ).toBe("No model available");
    expect(detail.style.display).toBe("");
    expect(button.disabled).toBe(false);
    dispose();
  });
});
