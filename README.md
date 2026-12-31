# Reasoning Translate

Translate a model's reasoning block on demand without changing the thread transcript.

Every reasoning block gets a small **translate** link. Clicking it translates the text and switches the link to **source**; clicking **source** brings the original text back. The plugin never rewrites stored messages or reasoning events — it only swaps the rendered block in the browser.

## Settings

Open the plugin's settings page and choose:

- **Translation language** — **System language** by default, which uses the language of the browser or device showing the reasoning block. Or pick a specific language to translate into it everywhere.
- **Google Translate (free)** — uses Google Translate's free web endpoint without an API key. The reasoning text is sent to Google. Markdown code blocks, inline code, and URLs are protected from translation. If Google Translate fails, the plugin falls back to the current thread model.
- **Current thread model** — use the model of the thread showing the reasoning block. Each translation spawns a hidden helper thread and may be expensive.
- **Selected model** — pick any provider/model available in BB's model picker. The selection also carries its reasoning level and optional service tier. If the selected model cannot run on the thread's machine, the plugin falls back to the thread's model.

Translations are cached in the plugin's SQLite database by source text, target language, and engine/model, so toggling back to a previously translated block is instant and free.

## How it works

The plugin frontend registers a content script that decorates BB's reasoning blocks with the `translate` / `source` control. Translation goes through the plugin backend RPC. With a BB model configured, the backend starts a hidden helper thread, asks it to return only the translation into the target language, and deletes the helper thread afterwards. With Google Translate selected, the backend calls the free Google Translate endpoint directly, protecting code and URLs with placeholders. The original reasoning text stays untouched in the DOM and in BB's event history.

## Requirements

A running BB 0.52+ server. Model-based translation needs at least one model provider available on the machine where the thread runs; Google Translate needs outbound HTTPS access to `translate.googleapis.com`.
