# LM Civitai (private)

Private browser extension (Chrome MV3 + Firefox MV3) that connects Civitai to the
[ComfyUI LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) backend.
A small alternative to the official "LM Civitai Extension", without license,
trial or analytics.

- **Manage downloads** from the popup: active downloads with progress, queue,
  history; pause/resume/cancel/remove/move to top/move to end/retry/clear.
  Badge counter on the icon.
- **Model pages** (`/models/<id>?modelVersionId=<vid>`): panel with a
  version picker (defaults to the version in the URL), *Download via LM* and
  *Add to queue*, plus status (In library / Previously downloaded / Queued /
  Downloading x%). It sits inline in Civitai's right sidebar, between the
  Create button card and the Download card, styled like a Civitai card (follows
  the light/dark theme). The anchor is found via stable traits (the
  `data-tour="model:download"` / `"model:create"` hooks, the `/api/download/models/`
  link, the exact "Create" button text), never via hashed class names, and is
  re-applied after SPA navigation and React re-renders. If no anchor shows up
  within ~2.5 s the panel falls back to a floating panel bottom-right.
  Optionally hide Civitai's own **Create** button there (setting, off by
  default; only that button, not the row of icon buttons).
- **Model cards** in lists: status badge and a `+ LM` button on hover.
  Optionally hide cards that are already in the library (**Ctrl+Shift+H**).
  *Previously downloaded* (in the download history, no longer in the library)
  comes from the same batch request `check-models-exist` (field
  `downloadedVersionIds`). The backend only fills that field with the fix on
  branch `fix/check-models-exist-downloaded-versions` of the fork; older
  backends always return `[]`, so the badge does not show on cards (the model
  panel does show it). If a card links to a specific version
  (`?modelVersionId=`), only that version counts.

## How it works

- The **queue lives in the backend** (LoRA Manager's SQLite). The backend has
  no runner for that queue itself; the extension starts waiting items
  (`download-model-get` with the row's `download_id`) up to the configured
  maximum of concurrent downloads. The backend sets rows to `downloading`
  itself and moves them to the history when done.
  Consequence: waiting items only start while the browser (with the extension)
  is open.
- Folder and filename: `use_default_paths=true`, so the default roots and
  templates from the LoRA Manager settings apply.
- All backend traffic goes through the background service worker; content
  scripts and the popup talk to it via runtime messaging. Only GET endpoints
  are used (ComfyUI's origin check blocks POSTs from extensions).
- Links in the popup open the Civitai site (civitai.com, .red or .green) the
  download was added from; otherwise the last used one, else civitai.com.

## Requirements

- [Bun](https://bun.sh) (used for installing, building and testing; no Node/npm needed).
- ComfyUI with `comfyui-lora-manager` (tested against the v1.3.0 source;
  for *Previously downloaded* on cards, the fix above).

## Install and build

```bash
bun install            # also runs `wxt prepare`
bun run build          # Chrome  -> .output/chrome-mv3
bun run build:firefox  # Firefox -> .output/firefox-mv3
bun run zip            # Chrome zip   (.output/*.zip)
bun run zip:firefox    # Firefox zip
bun run test           # unit tests (vitest)
```

Develop with hot reload: `bun run dev` (Chrome) or `bun run dev:firefox`.

## Load in the browser

**Chrome / Edge**
1. Open `chrome://extensions` and enable *Developer mode*.
2. *Load unpacked* → select `.output/chrome-mv3`.

**Firefox** (128+)
1. Open `about:debugging#/runtime/this-firefox`.
2. *Load Temporary Add-on…* → select `.output/firefox-mv3/manifest.json`.
   (Temporary: disappears on restart. Permanent install works with Firefox
   Developer Edition/Nightly using `xpinstall.signatures.required=false` and the zip.)
3. Firefox does not always grant host permissions automatically: open the
   extension settings and click *Grant permission* if needed.

## Configure

Open the settings (gear icon in the popup):

- **Address**: bare port (`8000`), `host:port`, or `http(s)://host[:port]`.
  Defaults to `127.0.0.1:8188`; the *Comfy Desktop (8000)* button is for ComfyUI Desktop.
  For non-local addresses the extension asks for host permission.
- *Test connection* uses `/api/lm/health-check`.
- Maximum concurrent downloads (1–5; the backend itself caps at 5).
- Panel on model pages, badges on cards, hiding library models.
- *Hide the Create button on model pages* (off by default; applies live).
- *Domain for links in the popup*: automatic (the site you downloaded from; default) or a fixed civitai.com / .red / .green.

## Troubleshooting

- **HTTP 403**: ComfyUI's origin check rejected the request. That check
  rejects *any* request (GET included) with `Sec-Fetch-Site: cross-site` or with
  an `Origin` header whose host differs from `Host` (e.g.
  `chrome-extension://…` or `moz-extension://…`). It therefore only works as
  long as the browser does not send such a header on GETs from the extension.
  If you still get a 403 (e.g. in Firefox), start ComfyUI with
  `--enable-cors-header`; that disables the origin check (the value only sets
  the `Access-Control-Allow-Origin` header).
- **Ctrl+Shift+H** is also Firefox's shortcut for the history library; use the
  toggle in the settings there if needed.

## Structure

```
src/
  lib/            api client, address normalization, URL parsing, Civitai origin, formatting, settings, messages, sidebar anchor, types
  background/     queue-runner (starts queue items, actions, badge), status-cache
  content/        model panel, card badges, styles
  entrypoints/    background, civitai.content, popup/, options/
tests/            vitest (address, URL parsing, Civitai origin, formatting, version state, card status, queue, sidebar anchor)
```
