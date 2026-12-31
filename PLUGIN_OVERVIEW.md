Show reasoning blocks in your language on demand, without touching the transcript.

## What you get

- A small `translate` link in every expanded reasoning block, including the live "Thinking…" indicator.
- Click `translate` to replace the displayed text with the translation; the link becomes `source`. Click `source` to return to the original text. The original reasoning stays untouched in BB's events and in any stored thread history.
- A settings page where you choose the target language (system language by default, or any supported language) and the translation engine: BB's current thread model, a selected provider/model, or free Google Translate. The chosen model's reasoning level and service tier are respected.
- Translations are cached by source text, target language, and engine/model, so returning to a previously translated block is instant.

## How it works

The plugin is a BB frontend content script plus a backend RPC. The content script observes BB's reasoning detail blocks and adds its own `translate` / `source` control next to them. It hides the original block and shows a sibling element with the translation, leaving React's nodes and BB's event data alone. Clicking `source` restores the original block.

With a BB model configured, the backend starts a hidden helper thread with the model and a prompt asking for only the translation into your target language; its answer is returned and the helper thread is deleted. If a selected model fails to start on the thread's machine, the plugin falls back to the current thread's model. With Google Translate selected, the backend calls Google's free web endpoint directly, protecting Markdown code and URLs with placeholders, and falls back to the current thread model if Google fails. When the language setting is "System language", the content script sends the language of the device/browser showing the reasoning block with each request.

## Requirements

BB 0.52+. Model-based translation needs at least one available model provider on the machine where the thread runs; Google Translate needs outbound HTTPS access to `translate.googleapis.com`.
