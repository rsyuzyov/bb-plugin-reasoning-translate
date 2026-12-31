import { useEffect, useState } from "react";
import {
  experimental_ProviderModelPicker as ProviderModelPicker,
  type ExperimentalProviderModelPickerValue,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type {
  LanguageConfiguration,
  reasoningTranslateRpcContract,
  TranslationModelConfiguration,
  TranslationModelSelection,
} from "./contract";
import {
  SYSTEM_LANGUAGE,
  SUPPORTED_LANGUAGES,
  languageNameForCode,
  resolveSystemLanguage,
} from "./languages";

type SaveState = "idle" | "saving" | "saved" | "error";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function selectionToPickerValue(
  selection: TranslationModelSelection,
): ExperimentalProviderModelPickerValue {
  return {
    providerId: selection.providerId,
    model: selection.model,
    reasoningLevel: selection.reasoningLevel,
    ...(selection.serviceTier === undefined
      ? {}
      : { serviceTier: selection.serviceTier }),
  };
}

function pickerValueToSelection(
  value: ExperimentalProviderModelPickerValue,
): TranslationModelSelection {
  return {
    providerId: value.providerId,
    model: value.model,
    reasoningLevel: value.reasoningLevel,
    ...(value.serviceTier === undefined
      ? {}
      : { serviceTier: value.serviceTier }),
  };
}

function pickerValueFromCatalog(
  providerId: string,
  models: readonly {
    model: string;
    isDefault: boolean;
    defaultReasoningEffort: string;
    supportedServiceTiers?: readonly { id: string }[];
  }[],
): ExperimentalProviderModelPickerValue | null {
  const model =
    models.find((candidate) => candidate.isDefault) ?? models[0] ?? null;
  if (model === null) return null;
  const tier =
    model.supportedServiceTiers?.find((candidate) => candidate.id === "default") ??
    model.supportedServiceTiers?.[0];
  return {
    providerId,
    model: model.model,
    reasoningLevel: model.defaultReasoningEffort,
    ...(tier === undefined ? {} : { serviceTier: tier.id }),
  };
}

async function loadDefaultPickerValue(
  sdk: ReturnType<typeof useSdk>,
): Promise<ExperimentalProviderModelPickerValue> {
  const first = await sdk.providers.models({});
  const firstProvider = first.providers[0];
  if (firstProvider !== undefined) {
    const value = pickerValueFromCatalog(firstProvider.id, [
      ...first.models,
      ...first.selectedOnlyModels,
    ]);
    if (value !== null) return value;
  }
  const providers = first.providers.length > 0 ? first.providers : await sdk.providers.list();
  for (const provider of providers) {
    if (!provider.available) continue;
    if (provider.id === firstProvider?.id) continue;
    const catalog = await sdk.providers.models({ providerId: provider.id });
    if (catalog.modelLoadError !== null) continue;
    const value = pickerValueFromCatalog(provider.id, [
      ...catalog.models,
      ...catalog.selectedOnlyModels,
    ]);
    if (value !== null) return value;
  }
  throw new Error("No models are available in BB.");
}

export function ReasoningTranslateSettings() {
  const rpc = useRpc<typeof reasoningTranslateRpcContract>();
  const sdk = useSdk();
  const [configuration, setConfiguration] =
    useState<TranslationModelConfiguration | null>(null);
  const [languageConfiguration, setLanguageConfiguration] =
    useState<LanguageConfiguration | null>(null);
  const [pickerValue, setPickerValue] =
    useState<ExperimentalProviderModelPickerValue | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [systemLocale] = useState(() => resolveSystemLanguage());

  useEffect(() => {
    let active = true;
    void Promise.all([
      rpc.call("getModelConfiguration"),
      rpc.call("getLanguageConfiguration"),
    ])
      .then(([loadedConfiguration, loadedLanguage]) => {
        if (!active) return;
        setConfiguration(loadedConfiguration);
        setLanguageConfiguration(loadedLanguage);
        if (loadedConfiguration.mode === "selected") {
          setPickerValue(selectionToPickerValue(loadedConfiguration.selection));
        }
        setSaveState("saved");
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        setError(errorMessage(loadError));
        setSaveState("error");
      });
    return () => {
      active = false;
    };
  }, [rpc]);

  async function saveLanguage(next: string): Promise<void> {
    const previous = languageConfiguration;
    setLanguageConfiguration({ language: next });
    setSaveState("saving");
    setError(null);
    try {
      const saved = await rpc.call("setLanguageConfiguration", {
        language: next,
      });
      setLanguageConfiguration(saved);
      setSaveState("saved");
    } catch (saveError) {
      setLanguageConfiguration(previous);
      setError(errorMessage(saveError));
      setSaveState("error");
    }
  }

  async function save(next: TranslationModelConfiguration): Promise<void> {
    const previous = configuration;
    setConfiguration(next);
    setSaveState("saving");
    setError(null);
    try {
      const saved = await rpc.call("setModelConfiguration", next);
      setConfiguration(saved);
      setSaveState("saved");
    } catch (saveError) {
      setConfiguration(previous);
      setError(errorMessage(saveError));
      setSaveState("error");
    }
  }

  async function selectMode(
    mode: "thread" | "selected" | "google",
  ): Promise<void> {
    if (configuration?.mode === mode) return;
    if (mode === "thread") {
      await save({ mode: "thread" });
      return;
    }
    if (mode === "google") {
      await save({ mode: "google" });
      return;
    }
    let nextValue = pickerValue;
    if (nextValue === null) {
      setSaveState("saving");
      setError(null);
      try {
        nextValue = await loadDefaultPickerValue(sdk);
      } catch (loadError) {
        setError(errorMessage(loadError));
        setSaveState("error");
        return;
      }
      setPickerValue(nextValue);
    }
    await save({
      mode: "selected",
      selection: pickerValueToSelection(nextValue),
    });
  }

  function handlePickerChange(
    value: ExperimentalProviderModelPickerValue,
  ): void {
    setPickerValue(value);
    if (configuration?.mode !== "selected") return;
    void save({
      mode: "selected",
      selection: pickerValueToSelection(value),
    });
  }

  if (configuration === null || languageConfiguration === null) {
    return (
      <div className="text-sm text-muted-foreground" role="status">
        {error ?? "Loading translation settings…"}
      </div>
    );
  }

  const languageOptions =
    languageConfiguration.language === SYSTEM_LANGUAGE ||
    SUPPORTED_LANGUAGES.some(
      (language) => language.code === languageConfiguration.language,
    )
      ? SUPPORTED_LANGUAGES
      : [
          {
            code: languageConfiguration.language,
            name: languageNameForCode(languageConfiguration.language),
          },
          ...SUPPORTED_LANGUAGES,
        ];

  return (
    <div className="w-full space-y-4">
      <div className="space-y-2 rounded-lg border border-border p-4">
        <label
          htmlFor="bb-reasoning-translate-language"
          className="block text-sm font-medium"
        >
          Translation language
        </label>
        <p className="text-xs text-muted-foreground">
          System language uses the language of the device or browser showing the
          reasoning block (currently {systemLocale}). Choose a specific language
          to translate into it everywhere.
        </p>
        <select
          id="bb-reasoning-translate-language"
          className="h-8 w-full max-w-xs rounded-md border border-border bg-background px-2 text-sm"
          value={languageConfiguration.language}
          disabled={saveState === "saving"}
          onChange={(event) => void saveLanguage(event.target.value)}
        >
          <option value={SYSTEM_LANGUAGE}>
            System language ({systemLocale})
          </option>
          {languageOptions.map((language) => (
            <option key={language.code} value={language.code}>
              {language.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-3 rounded-lg border border-border p-4">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="bb-reasoning-translate-mode"
            className="mt-1"
            checked={configuration.mode === "thread"}
            disabled={saveState === "saving"}
            onChange={() => void selectMode("thread")}
          />
          <span>
            <span className="block text-sm font-medium">
              Current thread model
            </span>
            <span className="block text-xs text-muted-foreground">
              Translate with the model of the thread showing the reasoning block.
              Each translation starts a hidden helper thread and can be
              expensive.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="bb-reasoning-translate-mode"
            className="mt-1"
            checked={configuration.mode === "selected"}
            disabled={saveState === "saving"}
            onChange={() => void selectMode("selected")}
          />
          <span>
            <span className="block text-sm font-medium">Selected model</span>
            <span className="block text-xs text-muted-foreground">
              Pick a model available in BB. The translation runs in a hidden
              helper thread and is cached by text, target language, and model.
            </span>
          </span>
        </label>
        {configuration.mode === "selected" && pickerValue !== null ? (
          <div className="flex items-center gap-2 pl-6">
            <ProviderModelPicker
              value={pickerValue}
              onChange={handlePickerChange}
              disabled={saveState === "saving"}
              className="h-7 max-w-full"
            />
          </div>
        ) : null}
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="bb-reasoning-translate-mode"
            className="mt-1"
            checked={configuration.mode === "google"}
            disabled={saveState === "saving"}
            onChange={() => void selectMode("google")}
          />
          <span>
            <span className="block text-sm font-medium">
              Google Translate (free)
            </span>
            <span className="block text-xs text-muted-foreground">
              Use Google Translate&apos;s free web endpoint without an API key.
              The reasoning text is sent to Google; if it fails, the plugin
              falls back to the current thread model.
            </span>
          </span>
        </label>
      </div>
      <div className="flex min-h-5 justify-end" aria-live="polite">
        {error !== null ? (
          <span className="text-xs text-destructive" role="alert">
            {error}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground" role="status">
            {saveState === "saving"
              ? "Saving…"
              : saveState === "saved"
                ? "Saved"
                : ""}
          </span>
        )}
      </div>
    </div>
  );
}
