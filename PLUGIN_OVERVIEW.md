Show reasoning blocks in Russian on demand, without touching the transcript.

## What you get

- A small `translate` link in every expanded reasoning block, including the live "Thinking…" indicator.
- Click `translate` to replace the displayed text with a Russian translation; the link becomes `source`. Click `source` to return to the original text. The original reasoning stays untouched in BB's events and in any stored thread history.
- A settings page where you pick the translation model from BB's provider/model catalog, or use the current thread's model. The chosen model's reasoning level and service tier are respected.
- Translations are cached by source text and model, so returning to a previously translated block is instant.

## How it works

The plugin is a BB frontend content script plus a backend RPC. The content script observes BB's reasoning detail blocks and adds its own `translate` / `source` control next to them. It hides the original block and shows a sibling element with the translation, leaving React's nodes and BB's event data alone. Clicking `source` restores the original block.

The backend starts a hidden helper thread with the configured model and a prompt asking for only the Russian translation. When the helper thread finishes, its answer is returned and the helper thread is deleted. If a selected model fails to start on the thread's machine, the plugin falls back to the current thread's model. No transcript messages are sent to a separate translation service.

## Requirements

BB 0.52+ and at least one available model provider. The translation model is resolved on the machine where the thread runs; a hidden helper thread uses the same project workspace.
