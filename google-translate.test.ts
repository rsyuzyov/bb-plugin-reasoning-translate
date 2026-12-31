import { describe, expect, it, vi } from "vitest";
import {
  GOOGLE_MAX_CHUNK_LENGTH,
  googleTranslateLanguageCode,
  protectTranslatableText,
  splitTranslationChunks,
  translateTextWithGoogle,
} from "./google-translate";

function googleResponse(translated: string): Response {
  return {
    ok: true,
    status: 200,
    json: async () => [
      [[translated, "source", null, null, 10]],
      null,
      "en",
    ],
  } as Response;
}

describe("Google Translate client", () => {
  it("maps language codes to Google Translate codes", () => {
    expect(googleTranslateLanguageCode("ru")).toBe("ru");
    expect(googleTranslateLanguageCode("zh")).toBe("zh-CN");
    expect(googleTranslateLanguageCode("zh-TW")).toBe("zh-TW");
  });

  it("protects code blocks, inline code, and URLs from translation", () => {
    const source = [
      "Look at `getUserData()` and https://example.com/path.",
      "",
      "```ts",
      "const value = 1;",
      "```",
      "",
      "Translate this.",
    ].join("\n");
    const protectedText = protectTranslatableText(source);
    expect(protectedText.text).not.toContain("getUserData");
    expect(protectedText.text).not.toContain("https://example.com/path");
    expect(protectedText.text).not.toContain("const value = 1");
    expect(protectedText.text).toContain("{{BBRT_0}}");
    expect(protectedText.restore(protectedText.text)).toBe(source);
  });

  it("translates through the free Google Translate endpoint and restores protected text", async () => {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        googleResponse("Посмотри на {{BBRT_0}} и {{BBRT_1}}."),
    );
    const translation = await translateTextWithGoogle({
      text: "Look at `getUserData()` and https://example.com/path.",
      targetLanguageCode: "ru",
      signal: new AbortController().signal,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(translation).toBe(
      "Посмотри на `getUserData()` и https://example.com/path.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = fetchMock.mock.calls[0]!;
    const url = new URL(String(rawUrl));
    expect(url.origin + url.pathname).toBe(
      "https://translate.googleapis.com/translate_a/single",
    );
    expect(url.searchParams.get("client")).toBe("gtx");
    expect(url.searchParams.get("sl")).toBe("auto");
    expect(url.searchParams.get("tl")).toBe("ru");
    expect(url.searchParams.get("dt")).toBe("t");
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("q")).toContain("{{BBRT_0}}");
    expect(body.get("q")).not.toContain("getUserData");
  });

  it("joins multiple response segments", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [[["Привет, ", "Hello, "], ["мир", "world"]], null, "en"],
    })) as unknown as typeof fetch;
    const translation = await translateTextWithGoogle({
      text: "Hello, world",
      targetLanguageCode: "ru",
      signal: new AbortController().signal,
      fetchImpl: fetchMock,
    });
    expect(translation).toBe("Привет, мир");
  });

  it("splits long text into chunks and preserves line breaks", async () => {
    const paragraphs = Array.from(
      { length: 120 },
      (_, index) => `Paragraph ${index} with several words in it.`,
    );
    const source = paragraphs.join("\n\n");
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = new URLSearchParams(String(init?.body));
        const query = body.get("q") ?? "";
        expect(query.length).toBeLessThanOrEqual(GOOGLE_MAX_CHUNK_LENGTH);
        return googleResponse(query.toUpperCase());
      },
    );
    const translation = await translateTextWithGoogle({
      text: source,
      targetLanguageCode: "ru",
      signal: new AbortController().signal,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(translation).toBe(source.toUpperCase());
  });

  it("splits chunks at paragraph boundaries", () => {
    const chunks = splitTranslationChunks(
      "First paragraph.\n\nSecond paragraph.",
      31,
    );
    expect(chunks.map((chunk) => chunk.content)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
    expect(chunks.map((chunk) => chunk.trailing)).toEqual(["\n\n", ""]);
  });

  it("reports rate limiting with an actionable message", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    await expect(
      translateTextWithGoogle({
        text: "Hello world",
        targetLanguageCode: "ru",
        signal: new AbortController().signal,
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow(/rate-limiting requests \(HTTP 429\)/u);
  });
});
