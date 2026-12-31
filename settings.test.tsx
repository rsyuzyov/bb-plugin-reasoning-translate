// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window.navigator, "language");
});

describe("reasoning translate settings", () => {
  it("defaults to the system language and saves an explicit language", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "ru-RU",
    });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          getModelConfiguration: () => ({ mode: "thread" }),
          getLanguageConfiguration: () => ({ language: "system" }),
          setModelConfiguration: (input) => input,
          setLanguageConfiguration: (input) => input,
        },
      },
    );
    const select = await slot.findByLabelText("Translation language");
    expect((select as HTMLSelectElement).value).toBe("system");
    expect(slot.getByText(/currently ru-RU/u)).toBeTruthy();
    expect(
      [...(select as HTMLSelectElement).options].some(
        (option) => option.value === "ru" && option.textContent === "Russian",
      ),
    ).toBe(true);

    fireEvent.change(select, { target: { value: "de" } });
    await waitFor(() => {
      expect(slot.rpcCalls).toContainEqual({
        method: "setLanguageConfiguration",
        input: { language: "de" },
      });
    });
    expect((select as HTMLSelectElement).value).toBe("de");
  });

  it("saves Google Translate as the translation engine", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          getModelConfiguration: () => ({ mode: "thread" }),
          getLanguageConfiguration: () => ({ language: "system" }),
          setModelConfiguration: (input) => input,
          setLanguageConfiguration: (input) => input,
        },
      },
    );
    const radio = await slot.findByRole("radio", {
      name: /Google Translate \(free\)/u,
    });
    fireEvent.click(radio);
    await waitFor(() => {
      expect(slot.rpcCalls).toContainEqual({
        method: "setModelConfiguration",
        input: { mode: "google" },
      });
    });
    expect((radio as HTMLInputElement).checked).toBe(true);
  });
});
