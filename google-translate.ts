export const GOOGLE_TRANSLATE_MODEL = "Google Translate";
export const GOOGLE_MAX_CHUNK_LENGTH = 4500;

const GOOGLE_TRANSLATE_ENDPOINT =
  "https://translate.googleapis.com/translate_a/single";
const PROTECTED_TEXT_PATTERN =
  /```[\s\S]*?```|~~~[\s\S]*?~~~|(`+)([^`\n]+?)\1|https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]]/gu;
const TARGET_SCRIPT_PATTERNS: Readonly<Record<string, string>> = {
  ru: "(?:\\p{Script=Cyrillic})",
  uk: "(?:\\p{Script=Cyrillic})",
  be: "(?:\\p{Script=Cyrillic})",
  bg: "(?:\\p{Script=Cyrillic})",
  kk: "(?:\\p{Script=Cyrillic})",
  ky: "(?:\\p{Script=Cyrillic})",
  mn: "(?:\\p{Script=Cyrillic})",
  sr: "(?:\\p{Script=Cyrillic})",
  tg: "(?:\\p{Script=Cyrillic})",
  tt: "(?:\\p{Script=Cyrillic})",
  ba: "(?:\\p{Script=Cyrillic})",
  ce: "(?:\\p{Script=Cyrillic})",
  el: "(?:\\p{Script=Greek})",
  ar: "(?:\\p{Script=Arabic})",
  fa: "(?:\\p{Script=Arabic})",
  ur: "(?:\\p{Script=Arabic})",
  he: "(?:\\p{Script=Hebrew})",
  hi: "(?:\\p{Script=Devanagari})",
  bn: "(?:\\p{Script=Bengali})",
  th: "(?:\\p{Script=Thai})",
  ka: "(?:\\p{Script=Georgian})",
  hy: "(?:\\p{Script=Armenian})",
  zh: "(?:\\p{Script=Han})",
  ja: "(?:\\p{Script=Han}|\\p{Script=Hiragana}|\\p{Script=Katakana})",
  ko: "(?:\\p{Script=Hangul})",
};

interface TranslationChunk {
  content: string;
  trailing: string;
}

interface ProtectedText {
  text: string;
  restore: (translated: string) => string;
}

interface GoogleTranslationReply {
  translation: string;
  detectedLanguage: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function googleTranslateLanguageCode(languageCode: string): string {
  const lower = languageCode.trim().toLowerCase();
  if (lower === "zh" || lower === "zh-cn" || lower === "zh-hans") {
    return "zh-CN";
  }
  if (lower === "zh-tw" || lower === "zh-hant") {
    return "zh-TW";
  }
  return lower;
}

function choosePlaceholderPrefix(
  text: string,
  initialPrefix = "BBRT",
): string {
  let prefix = initialPrefix;
  while (text.includes(`{{${prefix}_`)) prefix += "X";
  return prefix;
}

export function protectTranslatableText(text: string): ProtectedText {
  const prefix = choosePlaceholderPrefix(text);
  const protectedParts: string[] = [];
  const protectedText = text.replace(
    new RegExp(PROTECTED_TEXT_PATTERN.source, PROTECTED_TEXT_PATTERN.flags),
    (match) => {
      const index = protectedParts.push(match) - 1;
      return `{{${prefix}_${index}}}`;
    },
  );
  const restorePattern = new RegExp(
    `\\{\\{\\s*${prefix}_(\\d+)\\s*\\}\\}`,
    "gu",
  );
  return {
    text: protectedText,
    restore: (translated) =>
      translated.replace(restorePattern, (fullMatch, rawIndex: string) => {
        const index = Number(rawIndex);
        return Number.isInteger(index)
          ? (protectedParts[index] ?? fullMatch)
          : fullMatch;
      }),
  };
}

function baseLanguageCode(languageCode: string): string {
  const [base] = languageCode.trim().toLowerCase().split(/[-_]/u);
  return base ?? languageCode.trim().toLowerCase();
}

function protectTargetScriptFragments(
  text: string,
  targetLanguageCode: string,
): ProtectedText {
  const scriptPattern =
    TARGET_SCRIPT_PATTERNS[baseLanguageCode(targetLanguageCode)];
  if (scriptPattern === undefined) {
    return { text, restore: (translated) => translated };
  }
  const prefix = choosePlaceholderPrefix(text, "BBTGT");
  const quotedPattern = [
    `"[^"\\n]*${scriptPattern}[^"\\n]*"`,
    `«[^»\\n]*${scriptPattern}[^»\\n]*»`,
    `„[^“\\n]*${scriptPattern}[^“\\n]*“`,
  ].join("|");
  const unquotedPattern = `${scriptPattern}+(?:[ \\t,.;:!?()[\\]{}–—-]+${scriptPattern}+)*`;
  const pattern = new RegExp(
    `(?:${quotedPattern}|${unquotedPattern})`,
    "gu",
  );
  const protectedParts: string[] = [];
  const protectedText = text.replace(pattern, (match) => {
    const index = protectedParts.push(match) - 1;
    return `{{${prefix}_${index}}}`;
  });
  const restorePattern = new RegExp(
    `\\{\\{\\s*${prefix}_(\\d+)\\s*\\}\\}`,
    "gu",
  );
  return {
    text: protectedText,
    restore: (translated) =>
      translated.replace(restorePattern, (fullMatch, rawIndex: string) => {
        const index = Number(rawIndex);
        return Number.isInteger(index)
          ? (protectedParts[index] ?? fullMatch)
          : fullMatch;
      }),
  };
}

function hasTranslatableLetters(text: string): boolean {
  const withoutPlaceholders = text.replace(/\{\{[^{}]*\}\}/gu, " ");
  return /\p{L}/u.test(withoutPlaceholders);
}

function findChunkBoundary(text: string, maxLength: number): number {
  const window = text.slice(0, maxLength);
  const minPreferred = Math.floor(maxLength * 0.5);
  let cut = -1;
  for (const separator of [
    "\n\n",
    "\n",
    ". ",
    "! ",
    "? ",
    "; ",
    ", ",
    " ",
  ]) {
    const index = window.lastIndexOf(separator);
    if (index >= minPreferred) {
      cut = index + separator.length;
      break;
    }
  }
  if (cut === -1) cut = maxLength;
  const openPlaceholder = text.lastIndexOf("{{", cut);
  const closePlaceholder = text.lastIndexOf("}}", cut);
  if (openPlaceholder > closePlaceholder) {
    const placeholderEnd = text.indexOf("}}", openPlaceholder);
    if (placeholderEnd !== -1 && placeholderEnd + 2 <= maxLength) {
      cut = placeholderEnd + 2;
    } else if (openPlaceholder > 0) {
      cut = openPlaceholder;
    }
  }
  return Math.min(Math.max(cut, 1), maxLength);
}

export function splitTranslationChunks(
  text: string,
  maxLength = GOOGLE_MAX_CHUNK_LENGTH,
): TranslationChunk[] {
  if (maxLength < 1) {
    throw new Error("Chunk length must be positive.");
  }
  if (text.length <= maxLength) return [{ content: text, trailing: "" }];
  const chunks: TranslationChunk[] = [];
  let remaining = text;
  while (remaining.length > maxLength) {
    const cut = findChunkBoundary(remaining, maxLength);
    const piece = remaining.slice(0, cut);
    const trailing = /\s+$/u.exec(piece)?.[0] ?? "";
    const content = piece.slice(0, piece.length - trailing.length);
    chunks.push({
      content: content.length > 0 ? content : piece,
      trailing: content.length > 0 ? trailing : "",
    });
    remaining = remaining.slice(cut);
  }
  if (remaining.length > 0) {
    chunks.push({ content: remaining, trailing: "" });
  }
  return chunks;
}

function parseGoogleTranslationPayload(payload: unknown): string | null {
  if (!Array.isArray(payload)) return null;
  const segments: unknown = payload[0];
  if (!Array.isArray(segments)) return null;
  let translation = "";
  for (const segment of segments) {
    if (!Array.isArray(segment)) continue;
    const part: unknown = segment[0];
    if (typeof part === "string") translation += part;
  }
  return translation.length > 0 ? translation : null;
}

function parseGoogleDetectedLanguage(payload: unknown): string | null {
  if (!Array.isArray(payload)) return null;
  const detectedLanguage: unknown = payload[2];
  return typeof detectedLanguage === "string" && detectedLanguage.length > 0
    ? detectedLanguage
    : null;
}

async function requestGoogleTranslation(
  text: string,
  targetLanguageCode: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  sourceLanguageCode = "auto",
): Promise<GoogleTranslationReply> {
  const url = new URL(GOOGLE_TRANSLATE_ENDPOINT);
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", sourceLanguageCode);
  url.searchParams.set("tl", googleTranslateLanguageCode(targetLanguageCode));
  url.searchParams.set("dt", "t");
  const body = new URLSearchParams({ q: text }).toString();
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body,
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw new Error("Translation was cancelled.");
    throw new Error(`Google Translate request failed: ${errorMessage(error)}`);
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(
        "Google Translate is temporarily rate-limiting requests (HTTP 429). Try again later or choose a BB model in the plugin settings.",
      );
    }
    throw new Error(
      `Google Translate request failed (HTTP ${response.status}).`,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Google Translate returned an invalid response.");
  }
  const translation = parseGoogleTranslationPayload(payload);
  if (translation === null) {
    throw new Error("Google Translate returned an empty translation.");
  }
  return {
    translation,
    detectedLanguage: parseGoogleDetectedLanguage(payload),
  };
}

async function translateChunkWithGoogle(args: {
  text: string;
  targetLanguageCode: string;
  signal: AbortSignal;
  fetchImpl: typeof fetch;
}): Promise<string> {
  const firstReply = await requestGoogleTranslation(
    args.text,
    args.targetLanguageCode,
    args.signal,
    args.fetchImpl,
  );
  const detectedIsTarget =
    firstReply.detectedLanguage !== null &&
    baseLanguageCode(firstReply.detectedLanguage) ===
      baseLanguageCode(args.targetLanguageCode);
  if (!detectedIsTarget) return firstReply.translation;
  const protectedTarget = protectTargetScriptFragments(
    args.text,
    args.targetLanguageCode,
  );
  if (
    protectedTarget.text === args.text ||
    !hasTranslatableLetters(protectedTarget.text)
  ) {
    return firstReply.translation;
  }
  const retryReply = await requestGoogleTranslation(
    protectedTarget.text,
    args.targetLanguageCode,
    args.signal,
    args.fetchImpl,
  );
  return protectedTarget.restore(retryReply.translation);
}

export async function translateTextWithGoogle(args: {
  text: string;
  targetLanguageCode: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const protectedText = protectTranslatableText(args.text);
  const chunks = splitTranslationChunks(protectedText.text);
  const translatedParts: string[] = [];
  for (const chunk of chunks) {
    if (args.signal.aborted) throw new Error("Translation was cancelled.");
    const translatedContent =
      chunk.content.trim().length === 0
        ? chunk.content
        : await translateChunkWithGoogle({
            text: chunk.content,
            targetLanguageCode: args.targetLanguageCode,
            signal: args.signal,
            fetchImpl,
          });
    translatedParts.push(translatedContent, chunk.trailing);
  }
  const translated = protectedText.restore(translatedParts.join("")).trim();
  if (translated.length === 0) {
    throw new Error("Google Translate returned an empty translation.");
  }
  return translated;
}
