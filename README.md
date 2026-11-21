# LM Civitai (private)

Private browser extension (Chrome MV3 + Firefox MV3) that connects Civitai to the
[ComfyUI LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) backend.
A small alternative to the official "LM Civitai Extension", without license,
trial or analytics.

- **Manage downloads** from the popup: active downloads with progress, queue,
  history; pause/resume/cancel/remove/move to top/move to end/retry/clear, and
  *Pause queue* / *Resume queue* for the backend queue worker. Badge counter
  on the icon. Small *LM ⚙* and *Organize* buttons open LoRA Manager's own UI.
  The popup always renders: *Connecting…*, the queue, or a notice with the
  reason, the configured address, *Retry* and *Open settings*. The notice
  names the actual failure (see Troubleshooting): no connection, background
  service not responding, 403 origin check, backend error (HTTP 5xx), missing
  endpoint (HTTP 404) or an unexpected response. When the health check passes
  and only the queue request fails, the status dot turns amber ("Connected,
  but the queue request failed"). The Civitai page
  options (panel, badges, hide library cards, hide Create) stay editable in the
  popup either way. On any other site than https://civitai.com, .red or .green
  the popup notes that the page is not supported (queue and settings still work).
- **Model pages** (`/models/<id>?modelVersionId=<vid>`): panel with a
  version checklist (defaults to the version in the URL; several versions can
  be checked at once; hidden for a model with a single version) and one
  *Download* button that appends them to the queue, plus per-version status
  (In library / Previously downloaded / Queued / Downloading x%; the progress
  itself is in the popup). It sits inline in Civitai's right sidebar, between the
  Create button card and the Download card, styled like a Civitai card (follows
  the light/dark theme). The anchor is found via stable traits (the
  `data-tour="model:download"` / `"model:create"` hooks, the `/api/download/models/`
  link, the exact "Create" button text), never via hashed class names, and is
  re-applied after SPA navigation and React re-renders. If no anchor shows up
  within ~2.5 s the panel falls back to a floating panel bottom-right.
  The buttons work right away: the version list is read from the page itself
  when possible, and the backend's list (a Civitai lookup, slow when Civitai
  is) is merged in when it arrives. Until then the URL version is used
  ("loading versions…"); version lists are cached for the browser session.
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

- The **queue and its worker live in the backend** (LoRA Manager's SQLite
  queue plus a server-side worker on the fork branch `feat/queue-worker`).
  The worker starts waiting rows in queue order up to LoRA Manager's
  *Parallel queue downloads* setting (`download_queue_max_concurrent`,
  1–5, default 2), pauses on Civitai rate limits until the cooldown has
  passed, re-queues rows that an unclean shutdown left mid-download, and
  is woken right away when an item is added. Waiting downloads therefore
  start (and continue) with the browser closed.
- The extension only adds rows (`downloads/queue/add`), reads the queue for
  the popup, the badge and the card/panel status, and forwards actions as
  plain API calls. The panel's *Download* appends rows to the end of the
  queue; they start as soon as a slot is free. *Pause queue* / *Resume queue* call
  `downloads/queue/pause-all` / `resume-all` (the flag is stored in the
  backend; running downloads continue).
- The extension detects the worker through `queue_worker: true` in the
  `GET /api/lm/downloads/queue` response. Without it the popup shows a banner:
  waiting downloads will not start on that backend.
- Folder and filename: the worker uses the same code path as
  `download-model-get` with `use_default_paths=true`, so the default roots
  and templates from the LoRA Manager settings apply.
- All backend traffic goes through the background service worker; content
  scripts and the popup talk to it via runtime messaging. Only GET endpoints
  are used (ComfyUI's origin check blocks POSTs from extensions).
- Links in the popup open the Civitai site (civitai.com, .red or .green) the
  download was added from; otherwise the last used one, else civitai.com.

## Requirements

- [Bun](https://bun.sh) (used for installing, building and testing; no Node/npm needed).
- ComfyUI with `comfyui-lora-manager` from the fork, branch
  `feat/queue-worker` (based on v1.3.0 plus the *Previously downloaded* fix
  above). That branch adds the server-side queue worker; on an upstream
  build the popup warns that waiting downloads will not start. Restart
  ComfyUI after switching the branch.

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
- *Test connection* uses `/api/lm/health-check`. The settings page never
  waits for the backend: all settings stay editable and the status line shows
  *Not connected* with the reason when the check fails or times out (~6 s).
- Panel on model pages, badges on cards, hiding library models.
- *Hide the Create button on model pages* (off by default; applies live).
- *Domain for links in the popup*: automatic (the site you downloaded from; default) or a fixed civitai.com / .red / .green.
- *LoRA Manager settings* / *Auto organize*: open LoRA Manager's LoRAs page
  (`<backend>/loras`); LoRA Manager has no deep links for these, so a hint
  says where to click. Download folders, filename and folder templates,
  parallel queue downloads and organizing are configured there:
  - settings: gear icon at the top right; *General > Downloads* (parallel
    queue downloads), *Library > Default Roots* (download folders),
    *Organization* (path/filename templates, auto-organize exclusions);
  - auto organize: *Bulk* in the toolbar, select models (Ctrl+A selects the
    visible ones), right-click, *Auto-Organize Selected*.

## Permissions

- `storage`, `alarms`; host access to `127.0.0.1` / `localhost` (any port).
  Other backend hosts are requested at runtime (optional host permissions).
- `activeTab`: when you open the popup from the toolbar, it reads the active
  tab's URL once to show the "page not supported" notice. No `tabs` permission
  is used, so the extension cannot see other tabs' URLs.

## Troubleshooting

The popup and the settings page say which kind of failure occurred:

| Message | Meaning |
| --- | --- |
| *Can't reach LoRA Manager at …* / *Not connected* | No connection (refused, timeout, wrong address). Start ComfyUI or fix the address; for a non-local address also grant the host permission. |
| *The extension's background service is not responding* | The extension's own service worker did not answer. Retry or reload the extension. |
| *ComfyUI rejected the request (origin check)* | HTTP 403, see below. |
| *LoRA Manager responded with an error (HTTP 5xx)* | The backend answered with an error; the ComfyUI console has the details. |
| *This LoRA Manager version doesn't support …* | HTTP 404: the endpoint is missing (e.g. the download queue needs the fork build). |
| *LoRA Manager sent an unexpected response* | Not JSON or an unexpected shape; is the address really ComfyUI with LoRA Manager? |

- **HTTP 403**: ComfyUI's origin check rejected the request. That check
  rejects *any* request (GET included) with `Sec-Fetch-Site: cross-site` or with
  an `Origin` header whose host differs from `Host` (e.g.
  `chrome-extension://…` or `moz-extension://…`). It therefore only works as
  long as the browser does not send such a header on GETs from the extension.
  If you still get a 403 (e.g. in Firefox), start ComfyUI with
  `--enable-cors-header`; that disables the origin check (the value only sets
  the `Access-Control-Allow-Origin` header).
- **"This backend has no queue worker"** in the popup: ComfyUI runs a
  LoRA Manager build without `feat/queue-worker`; switch the fork to that
  branch and restart ComfyUI.
- **Ctrl+Shift+H** is also Firefox's shortcut for the history library; use the
  toggle in the settings there if needed.

## Structure

```
src/
  lib/            api client, error classification, address normalization, URL parsing, Civitai origin, LM links, formatting, settings, messages, popup state machine, timeouts, sidebar anchor, types
  background/     queue (queue reads, actions, badge; no download starts), status-cache
  content/        model panel, card badges, styles
  entrypoints/    background, civitai.content, popup/, options/
tests/            vitest (address, URL parsing, Civitai origin, formatting, version state, card status, queue client, sidebar anchor)
```
