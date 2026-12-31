import {
  createFakePluginHost,
  makeThreadResponse,
  type FakePluginHost,
} from "@get-bb/plugin-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import reasoningTranslatePlugin from "./server";

const SOURCE_THREAD_ID = "thr_source";
const HELPER_THREAD_ID = "thr_helper";

const sourceThread = makeThreadResponse({
  id: SOURCE_THREAD_ID,
  projectId: "proj_1",
  environmentId: "env_1",
  providerId: "acp-test",
  status: "idle",
});

const activeHelperThread = makeThreadResponse({
  id: HELPER_THREAD_ID,
  projectId: "proj_1",
  environmentId: "env_1",
  providerId: "provider-x",
  status: "active",
  visibility: "hidden",
});

function createHost(options?: {
  spawn?: ReturnType<typeof vi.fn>;
  defaultExecutionOptions?: ReturnType<typeof vi.fn>;
  providerModels?: ReturnType<typeof vi.fn>;
}): FakePluginHost {
  const spawn =
    options?.spawn ??
    vi.fn(async () => makeThreadResponse({ ...activeHelperThread }));
  const host = createFakePluginHost({
    pluginId: "reasoning-translate",
    sdk: {
      threads: {
        get: async ({ threadId }: { threadId: string }) => {
          if (threadId === SOURCE_THREAD_ID) return sourceThread;
          if (threadId === HELPER_THREAD_ID) return activeHelperThread;
          throw new Error(`Unexpected thread ${threadId}`);
        },
        spawn,
        output: async () => ({ output: null }),
        delete: async () => ({ ok: true }) as never,
        stop: async () => ({ ok: true, status: "idle" }) as never,
        ...(options?.defaultExecutionOptions === undefined
          ? {}
          : { defaultExecutionOptions: options.defaultExecutionOptions }),
      },
      providers: {
        models:
          options?.providerModels ??
          (async () => ({
            providers: [],
            permissionCeiling: "full",
            models: [],
            selectedOnlyModels: [],
            modelLoadError: null,
          })),
      },
    },
  });
  return host;
}

async function loadHost(options?: Parameters<typeof createHost>[0]) {
  const host = createHost(options);
  await reasoningTranslatePlugin(host.bb);
  return host;
}

describe("reasoning translate server", () => {
  it("stores and returns the translation model configuration", async () => {
    const host = await loadHost();
    await expect(
      host.harness.callRpc("getModelConfiguration", null),
    ).resolves.toEqual({ mode: "thread" });

    const configuration = {
      mode: "selected" as const,
      selection: {
        providerId: "acp-opencode",
        model: "opencode-go/deepseek-v4.1-flash",
        reasoningLevel: "low",
        serviceTier: "default",
      },
    };
    await expect(
      host.harness.callRpc("setModelConfiguration", configuration),
    ).resolves.toEqual(configuration);
    await expect(
      host.harness.callRpc("getModelConfiguration", null),
    ).resolves.toEqual(configuration);
    await expect(
      host.bb.storage.kv.get("modelConfiguration"),
    ).resolves.toEqual(configuration);

    await expect(
      host.harness.callRpc("getLanguageConfiguration", null),
    ).resolves.toEqual({ language: "system" });
    await expect(
      host.harness.callRpc("setLanguageConfiguration", { language: "de" }),
    ).resolves.toEqual({ language: "de" });
    await expect(
      host.harness.callRpc("getLanguageConfiguration", null),
    ).resolves.toEqual({ language: "de" });
    await expect(
      host.bb.storage.kv.get("languageConfiguration"),
    ).resolves.toEqual({ language: "de" });
  });

  it("translates with a selected model in a hidden helper thread and caches the result", async () => {
    const spawn = vi.fn(async () =>
      makeThreadResponse({ ...activeHelperThread }),
    );
    const host = await loadHost({ spawn });
    await host.harness.callRpc("setModelConfiguration", {
      mode: "selected",
      selection: {
        providerId: "provider-x",
        model: "model-y",
        reasoningLevel: "low",
      },
    });

    const translationPromise = host.harness.callRpc("translate", {
      text: "Hello world",
      threadId: SOURCE_THREAD_ID,
      systemLanguage: "ru-RU",
    });
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledTimes(1);
    });
    expect(host.harness.inspection.sdk.callsTo("threads.spawn")).toEqual([
      [
        {
          projectId: "proj_1",
          environment: { type: "reuse", environmentId: "env_1" },
          prompt: expect.stringMatching(
            /into Russian[\s\S]*<reasoning_text>\nHello world\n<\/reasoning_text>/u,
          ),
          title: "Translate reasoning",
          visibility: "hidden",
          providerId: "provider-x",
          model: "model-y",
          reasoningLevel: "low",
          permissionMode: "full",
          pluginMetadata: { purpose: "reasoning-translation" },
          origin: "plugin",
          originPluginId: "reasoning-translate",
        },
      ],
    ]);

    await host.harness.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: HELPER_THREAD_ID, status: "idle" }),
      lastAssistantText: "Привет, мир",
    });
    await expect(translationPromise).resolves.toEqual({
      translation: "Привет, мир",
      model: "model-y",
      language: "Russian",
      cached: false,
    });
    expect(host.harness.inspection.sdk.callsTo("threads.delete")).toHaveLength(
      1,
    );

    await expect(
      host.harness.callRpc("translate", {
        text: "Hello world",
        threadId: SOURCE_THREAD_ID,
        systemLanguage: "ru-RU",
      }),
    ).resolves.toEqual({
      translation: "Привет, мир",
      model: "model-y",
      language: "Russian",
      cached: true,
    });
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("uses the current thread model with the cheapest supported reasoning level when mode is thread", async () => {
    const spawn = vi.fn(async () =>
      makeThreadResponse({ ...activeHelperThread }),
    );
    const defaultExecutionOptions = vi.fn(async () => ({
      model: "thread-model",
      serviceTier: "default",
      reasoningLevel: "max",
      permissionMode: "full",
      source: "client/turn/requested",
    }));
    const providerModels = vi.fn(async () => ({
      providers: [],
      permissionCeiling: "full",
      models: [
        {
          id: "thread-model",
          model: "thread-model",
          displayName: "Thread model",
          description: "",
          reasoningDiscovery: "known" as const,
          supportedReasoningEfforts: [
            { reasoningEffort: "high", description: "High" },
            { reasoningEffort: "low", description: "Low" },
          ],
          defaultReasoningEffort: "high",
          isDefault: true,
        },
      ],
      selectedOnlyModels: [],
      modelLoadError: null,
    }));
    const host = await loadHost({
      spawn,
      defaultExecutionOptions,
      providerModels,
    });

    const translationPromise = host.harness.callRpc("translate", {
      text: "Reasoning text",
      threadId: SOURCE_THREAD_ID,
      systemLanguage: "ru-RU",
    });
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledTimes(1);
    });
    expect(defaultExecutionOptions).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: SOURCE_THREAD_ID }),
    );
    expect(providerModels).toHaveBeenCalledWith(
      expect.objectContaining({
        environmentId: "env_1",
        providerId: "acp-test",
        selectedModel: "thread-model",
      }),
    );
    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: "acp-test",
        model: "thread-model",
        reasoningLevel: "low",
        prompt: expect.stringMatching(/into Russian/u),
      }),
    );

    await host.harness.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: HELPER_THREAD_ID, status: "idle" }),
      lastAssistantText: "Текст размышлений",
    });
    await expect(translationPromise).resolves.toEqual({
      translation: "Текст размышлений",
      model: "thread-model",
      language: "Russian",
      cached: false,
    });
  });

  it("translates into the configured language instead of the system language", async () => {
    const spawn = vi.fn(async () =>
      makeThreadResponse({ ...activeHelperThread }),
    );
    const host = await loadHost({ spawn });
    await host.harness.callRpc("setModelConfiguration", {
      mode: "selected",
      selection: {
        providerId: "provider-x",
        model: "model-y",
        reasoningLevel: "low",
      },
    });
    await host.harness.callRpc("setLanguageConfiguration", { language: "de" });

    const translationPromise = host.harness.callRpc("translate", {
      text: "Hello world",
      threadId: SOURCE_THREAD_ID,
      systemLanguage: "ru-RU",
    });
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledTimes(1);
    });
    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining("into German"),
      }),
    );
    await host.harness.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: HELPER_THREAD_ID, status: "idle" }),
      lastAssistantText: "Hallo Welt",
    });
    await expect(translationPromise).resolves.toEqual({
      translation: "Hallo Welt",
      model: "model-y",
      language: "German",
      cached: false,
    });
  });

  it("translates with Google Translate without spawning a helper thread and caches the result", async () => {
    const spawn = vi.fn(async () =>
      makeThreadResponse({ ...activeHelperThread }),
    );
    const host = await loadHost({ spawn });
    await host.harness.callRpc("setModelConfiguration", { mode: "google" });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        [["Привет, мир", "Hello world", null, null, 10]],
        null,
        "en",
      ],
    }));
    vi.stubGlobal("fetch", fetchMock);

    const input = {
      text: "Hello world",
      threadId: SOURCE_THREAD_ID,
      systemLanguage: "ru-RU",
    };
    await expect(host.harness.callRpc("translate", input)).resolves.toEqual({
      translation: "Привет, мир",
      model: "Google Translate",
      language: "Russian",
      cached: false,
    });
    expect(spawn).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = fetchMock.mock.calls[0]!;
    const url = new URL(String(rawUrl));
    expect(url.searchParams.get("tl")).toBe("ru");
    expect(new URLSearchParams(String(init?.body)).get("q")).toBe(
      "Hello world",
    );

    await expect(host.harness.callRpc("translate", input)).resolves.toEqual({
      translation: "Привет, мир",
      model: "Google Translate",
      language: "Russian",
      cached: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the thread model when Google Translate fails", async () => {
    const spawn = vi.fn(async () =>
      makeThreadResponse({ ...activeHelperThread }),
    );
    const defaultExecutionOptions = vi.fn(async () => ({
      model: "thread-model",
      serviceTier: "default",
      reasoningLevel: "max",
      permissionMode: "full",
      source: "client/turn/requested",
    }));
    const host = await loadHost({ spawn, defaultExecutionOptions });
    await host.harness.callRpc("setModelConfiguration", { mode: "google" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 429,
        json: async () => ({}),
      })),
    );

    const translationPromise = host.harness.callRpc("translate", {
      text: "Hello world",
      threadId: SOURCE_THREAD_ID,
      systemLanguage: "ru-RU",
    });
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledTimes(1);
    });
    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: "acp-test",
        model: "thread-model",
        prompt: expect.stringMatching(/into Russian/u),
      }),
    );
    await host.harness.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: HELPER_THREAD_ID, status: "idle" }),
      lastAssistantText: "Перевод модели",
    });
    await expect(translationPromise).resolves.toEqual({
      translation: "Перевод модели",
      model: "thread-model",
      language: "Russian",
      cached: false,
    });
  });
});
