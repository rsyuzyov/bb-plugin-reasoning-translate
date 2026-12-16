import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { mountReasoningTranslateContentScript } from "./content-script";
import { ReasoningTranslateSettings } from "./settings";

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "reasoning-translate",
    mount({ pluginId, signal }) {
      return mountReasoningTranslateContentScript({ pluginId, signal });
    },
  });
  app.slots.settingsSection({
    id: "translation-model",
    title: "Translation model",
    description:
      "Choose which model translates reasoning blocks. Translation changes only the displayed block; the thread transcript stays untouched.",
    component: ReasoningTranslateSettings,
  });
});
