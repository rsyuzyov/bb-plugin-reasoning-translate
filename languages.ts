export const SYSTEM_LANGUAGE = "system";

export interface SupportedLanguage {
  readonly code: string;
  readonly name: string;
}

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  { code: "en", name: "English" },
  { code: "ru", name: "Russian" },
  { code: "uk", name: "Ukrainian" },
  { code: "be", name: "Belarusian" },
  { code: "kk", name: "Kazakh" },
  { code: "de", name: "German" },
  { code: "fr", name: "French" },
  { code: "es", name: "Spanish" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "nl", name: "Dutch" },
  { code: "sv", name: "Swedish" },
  { code: "no", name: "Norwegian" },
  { code: "da", name: "Danish" },
  { code: "fi", name: "Finnish" },
  { code: "pl", name: "Polish" },
  { code: "cs", name: "Czech" },
  { code: "sk", name: "Slovak" },
  { code: "hu", name: "Hungarian" },
  { code: "ro", name: "Romanian" },
  { code: "bg", name: "Bulgarian" },
  { code: "el", name: "Greek" },
  { code: "sr", name: "Serbian" },
  { code: "hr", name: "Croatian" },
  { code: "sl", name: "Slovenian" },
  { code: "lt", name: "Lithuanian" },
  { code: "lv", name: "Latvian" },
  { code: "et", name: "Estonian" },
  { code: "tr", name: "Turkish" },
  { code: "ar", name: "Arabic" },
  { code: "he", name: "Hebrew" },
  { code: "fa", name: "Persian" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "ur", name: "Urdu" },
  { code: "id", name: "Indonesian" },
  { code: "ms", name: "Malay" },
  { code: "vi", name: "Vietnamese" },
  { code: "th", name: "Thai" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "mn", name: "Mongolian" },
  { code: "ka", name: "Georgian" },
  { code: "hy", name: "Armenian" },
  { code: "az", name: "Azerbaijani" },
  { code: "uz", name: "Uzbek" },
  { code: "ky", name: "Kyrgyz" },
  { code: "tg", name: "Tajik" },
  { code: "tk", name: "Turkmen" },
  { code: "tt", name: "Tatar" },
  { code: "ba", name: "Bashkir" },
  { code: "ce", name: "Chechen" },
];

const LANGUAGE_NAMES = new Map(
  SUPPORTED_LANGUAGES.map((language) => [language.code, language.name]),
);

export function normalizeLanguageCode(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  const [base] = trimmed.split(/[-_]/u);
  return (base ?? trimmed).toLowerCase();
}

export function languageNameForCode(code: string): string {
  const normalized = normalizeLanguageCode(code);
  if (normalized.length === 0) return "English";
  const known = LANGUAGE_NAMES.get(normalized);
  if (known !== undefined) return known;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(
      normalized,
    );
    if (typeof name === "string" && name.trim().length > 0) return name.trim();
  } catch {
    // Fall through to the code itself for unknown locales.
  }
  return normalized;
}

export function resolveSystemLanguage(): string {
  if (typeof navigator !== "undefined") {
    const language =
      typeof navigator.language === "string" ? navigator.language.trim() : "";
    if (language.length > 0) return language;
    if (Array.isArray(navigator.languages)) {
      for (const candidate of navigator.languages) {
        if (typeof candidate === "string" && candidate.trim().length > 0) {
          return candidate.trim();
        }
      }
    }
  }
  try {
    const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
    if (typeof locale === "string" && locale.trim().length > 0) {
      return locale.trim();
    }
  } catch {
    // Fall through to English.
  }
  return "en";
}
