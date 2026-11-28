# MooBox LM

MooBox LM — private companion extension for LoRA Manager (Civitai). A
browser extension (Chrome MV3 + Firefox MV3) that connects Civitai to the
[ComfyUI LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) backend.
Versions up to 0.2.0 were named *LM Civitai*; the Firefox add-on id is unchanged.
A small alternative to the official "LM Civitai Extension", without license,
trial or analytics.

- **Manage downloads** from the popup: active downloads with progress, queue,
  history; pause/resume/cancel/remove/move to top/move to end/retry/clear, and
  *Pause queue* / *Resume queue* for the backend queue worker. Badge counter
  on the icon. The stats line shows active downloads against the worker's
  limit ("2 of 4 active"); banners say when the queue is paused, when Civitai
  rate-limits LoRA Manager (with the remaining cooldown) and when the worker
  loop is not running. Small *Library*, *LM ⚙* and *Organize* links (and
  *Downloads page* in the queue toolbar with the modern UI) open LoRA
  Manager's own web UI (see *LoRA Manager interface* below).
  The popup always renders: *Connecting…*, the queue, or a notice with the
  reason, the configured address, *Retry* and *Open settings*. The notice
  names the actual failure (see Troubleshooting): no connection, background
  service not responding, 403 origin check, 403 from LoRA Manager's request
  guard (`csrf_blocked`), 403 from its Host check (`host_not_allowed`), backend error (HTTP 5xx), missing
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
  For a model with local files the panel has an **Open in LoRA Manager** link
  under *Download*. With the modern UI it opens the model's detail drawer
  (`/lm-ui/<library>?open=<file_path>`; the file of the version shown on the
  page when that version is in the library). The file path comes from the
  read-only list endpoint `GET /api/lm/<library>/list?civitai_model_id=<id>`
  (`check-models-exist` and `model-versions-status` return no file path);
  when it finds no file it opens a search for the model name instead. With
  the classic UI it opens the library page of the model's type (the classic
  UI has no per-model link).
- **Model cards** in lists: status badge and a `+ LM` button on hover.
  Optionally hide cards that are already in the library (**Ctrl+Shift+H**).
  *Previously downloaded* (in the download history, no longer in the library)
  comes from the same batch request `check-models-exist` (field
  `downloadedVersionIds`, only filled for models without local files). Older
  backends always return `[]`, so the badge does not show on cards there (the
  model panel does show it). If a card links to a specific version
  (`?modelVersionId=`), only that version counts.

## How it works

- The **queue and its worker live in the backend** (LoRA Manager's SQLite
  queue plus the server-side queue worker of the fork).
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
  and templates from the LoRA Manager settings apply. (Rows added by the
  modern UI's download dialog can carry their own `destination`; the
  extension does not set one and only shows such rows.)
- The version list of a model page comes from `model-versions-status`; the
  fork caches it on the backend (`cached` / `stale` / `source` in the
  answer) and the extension caches it for the browser session as well. On a
  Civitai rate limit (HTTP 429 with `retryAfter`) the extension does not
  retry right away but waits for `retryAfter` before asking again.
- All backend traffic goes through the background service worker; content
  scripts and the popup talk to it via runtime messaging. Only GET endpoints
  are used (ComfyUI's origin check blocks POSTs from extensions). Several of
  them change state; see *Request guard* below.
- Links in the popup open the Civitai site (civitai.com, .red or .green) the
  download was added from; otherwise the last used one, else civitai.com.

## Request guard (state-changing GET routes)

The fork guards the GET routes that change state
(`py/utils/request_guard.py`, documented in its `ui/README.md`, section
*Request guard for state-changing GET routes*). Of the routes the extension
calls, these are guarded:

| Extension action | Guarded route |
| --- | --- |
| *Download* (panel, card badge) | `downloads/queue/add`; `downloads/queue/move-to-top` for *Download now* |
| Pause / resume / cancel a download | `pause-download`, `resume-download`, `cancel-download-get`; fallbacks `downloads/queue/status`, `downloads/queue/complete` |
| Remove, move to top / end, clear | `downloads/queue/remove`, `move-to-top`, `move-to-end`, `clear` |
| *Pause queue* / *Resume queue* | `downloads/queue/pause-all`, `resume-all` |
| History: retry, retry all, remove, clear | `downloads/history/retry`, `retry-all`, `delete`, `clear` |

Everything else the extension calls is a read and is not guarded:
`health-check`, `downloads/queue`, `downloads/history`,
`download-progress/<id>`, `model-versions-status`, `check-models-exist`,
`<library>/list` and the `GET /lm-ui/` probe. The badge alarm and the popup
poll only use these reads, so polling never hits the guard.

For a guarded route the backend allows a request with `Sec-Fetch-Site:
same-origin` or `none`, with an `Origin` of scheme `chrome-extension`,
`moz-extension` or `safari-web-extension`, with an `X-LM-Client` header and
no foreign `Origin`, or with neither `Sec-Fetch-Site` nor `Origin`
(non-browser clients). The extension relies on the first two: its
background fetches carry either `Sec-Fetch-Site: none` or its own
extension `Origin`. It deliberately sends **no custom header** (no
`X-LM-Client`): it is not needed, and a custom header can make the browser
send a CORS preflight (`OPTIONS`), which ComfyUI only answers with CORS
headers when started with `--enable-cors-header`; downloads and queue actions
would then fail. A test pins that no request carries a custom header.

Anything else gets HTTP 403 with
`{"success": false, "error": "Cross-site request blocked: ...", "code": "csrf_blocked"}`.
The extension shows that as *LoRA Manager blocked the request as cross-site*
(distinct from ComfyUI's plain 403 origin check), fails the action once
without retrying or calling a fallback route, and stops a multi-version
*Download* after the first rejection. See Troubleshooting.

### Host check

The fork also checks the `Host` header of every LoRA Manager route (reads
included) against DNS rebinding. IP addresses, `localhost` and
`*.localhost` are always allowed, so the usual `127.0.0.1:8188` setup is not
affected. A hostname such as `comfy.lan:8188` or a reverse-proxy domain must
be listed in LoRA Manager's `allowed_hosts` setting (or the environment
variable `LORA_MANAGER_ALLOWED_HOSTS`, comma-separated); otherwise every
request gets HTTP 403
`{"success": false, "error": "Host not allowed: <host>. ...", "code": "host_not_allowed"}`.
The extension shows that as *LoRA Manager refuses this hostname (Host not
allowed)*, treats it like `csrf_blocked` (no retries or fallback routes, a
multi-version *Download* stops after the first rejection), and the settings
page shows a short hint under the address field whenever the address uses a
hostname.

## Requirements

- [Bun](https://bun.sh) (used for installing, building and testing; no Node/npm needed).
- A Chromium-based browser (Chrome / Edge) or Firefox 140+.
- ComfyUI with `comfyui-lora-manager` from the fork (branch `main`; checked
  against commit `1292409f`). What the extension needs from it:

  | Backend feature | Needed for | Without it |
  | --- | --- | --- |
  | Server-side queue worker (`queue_worker` / `worker` in `downloads/queue`) | waiting downloads start | popup banner: waiting downloads will not start |
  | `downloads/queue/pause-all` / `resume-all` | *Pause queue* / *Resume queue* | button hidden (no worker) or an error |
  | `downloadedVersionIds` in `check-models-exist` | *Previously downloaded* on cards | no badge on cards |
  | Modern UI at `/lm-ui/` (optional) | links to the modern UI, model drawer link | links open the classic pages |
  | Version-list cache, `destination` column (optional) | fewer Civitai lookups; rows from the modern UI's dialog | still works |

  Restart ComfyUI after updating the fork.

## Install and build

```bash
bun install            # also runs `wxt prepare`
bun run build          # Chrome  -> .output/chrome-mv3
bun run build:firefox  # Firefox -> .output/firefox-mv3
bun run zip            # Chrome zip   (.output/*.zip)
bun run zip:firefox    # Firefox zip + sources zip
bun run test           # unit tests (vitest)
bun run check:release  # pre-upload check (versions, Firefox manifest, zip names)
bun run icons          # regenerate the logo SVGs and icon PNGs (see Branding)
```

Develop with hot reload: `bun run dev` (Chrome) or `bun run dev:firefox`.

## Load in the browser

**Chrome / Edge**
1. Open `chrome://extensions` and enable *Developer mode*.
2. *Load unpacked* → select `.output/chrome-mv3`.

**Firefox** (140+), temporary (development)
1. Open `about:debugging#/runtime/this-firefox`.
2. *Load Temporary Add-on…* → select `.output/firefox-mv3/manifest.json`.
   (Temporary: disappears on restart. For a permanent install in regular
   Firefox see [Install in Firefox permanently (signed
   XPI)](#install-in-firefox-permanently-signed-xpi). Firefox Developer
   Edition/Nightly can also install the unsigned zip with
   `xpinstall.signatures.required=false`.)
3. Firefox does not always grant host permissions automatically: open the
   extension settings and click *Grant permission* if needed.

## Install in Firefox permanently (signed XPI)

Regular Firefox (release and ESR) only installs add-ons signed by Mozilla.
This extension is signed through addons.mozilla.org (AMO) as an **unlisted**
add-on ("On your own" / self-distribution): Mozilla signs the file, but the
add-on is not listed or searchable on AMO. A pushed `vX.Y.Z` tag now
uploads the release to AMO and attaches the signed `.xpi` to the GitHub
Release (see [Automated releases (GitHub
Actions)](#automated-releases-github-actions)); the manual upload steps below
remain valid as a fallback. You install the signed `.xpi` yourself.

Facts that shape the steps below:

- **Firefox 140 or newer.** The manifest declares
  `data_collection_permissions` (required for new AMO submissions since
  2025-11-03; this extension collects nothing, so it declares `none`), and
  Firefox supports that key from 140 on. `strict_min_version` is therefore
  `140.0`.
- **Add-on id**: the constant `GECKO_ID` in `config/manifest.ts`, the single
  source for the manifest, the scripts and the workflows (currently
  `moobox-lm@local` since 0.4.0; this README names the current literal only
  here and in the migration heading). It must stay the same: Firefox and AMO
  identify the add-on by it, so a new id is a new add-on (no upgrade,
  settings lost, and its first AMO submission is manual; see [First
  submission of a new add-on id](#first-submission-of-a-new-add-on-id)). It
  changed once, in 0.4.0: see [Migrating to 0.4.0](#migrating-to-040). The id
  is Firefox-only; Chrome and Edge do not use it.
- **Every upload needs a new version number.** AMO accepts a version number
  only once per add-on, also when that upload was rejected or deleted. Bump
  the version (see [Versions and releases](#versions-and-releases)) before
  each upload.
- **The sources zip is required.** The build bundles and minifies the code,
  so Mozilla needs the source code and build instructions
  ([Build instructions for Mozilla reviewers](#build-instructions-for-mozilla-reviewers)).
- **No automatic updates.** The repository is private, so there is no public
  HTTPS address for an update manifest (`update_url`). Upgrades are manual:
  install the newer signed `.xpi` over the old one.

### First install

1. **Prerequisites**: Bun (see [Requirements](#requirements)), this
   repository with a clean checkout of the release commit, and Firefox 140+.
2. **Mozilla account**: open <https://addons.mozilla.org/developers/>, sign
   in or create a Mozilla account, and accept the developer agreement when
   asked. (Do this yourself; never give the account or API keys to a script
   or an agent.)
3. **Build the upload files**:

   ```bash
   bun install --frozen-lockfile
   bun run build && bun run build:firefox && bun run zip && bun run zip:firefox
   bun run check:release
   ```

   `check:release` must print *ready for AMO*. The files for Mozilla are:
   - `.output/moobox-lm-X.Y.Z-firefox.zip` (the add-on)
   - `.output/moobox-lm-X.Y.Z-sources.zip` (the source code)
4. **Submit**: in the Developer Hub click *Submit a New Add-on*. On *How to
   Distribute this Version* choose **On your own** and click *Continue*.
5. **Upload**: click *Select a file*, pick the `-firefox.zip`, and wait for
   the validator. Errors block the upload; warnings do not. A warning about
   Firefox for Android is expected (the extension targets desktop Firefox).
   Select the platform (Firefox desktop) and click *Continue*.
6. **Source code**: when asked whether you need to submit source code,
   answer **Yes**, click *Browse* and upload the `-sources.zip`. If there is a
   field for notes to the reviewer, paste the short version of the build
   instructions:

   ```
   Built with Bun 1.4.4 (https://bun.sh) on Windows 11; also builds on Linux/macOS.
   unzip the sources, then:
     bun install --frozen-lockfile
     bun run zip:firefox
   The add-on is .output/firefox-mv3/ (zipped as
   .output/moobox-lm-X.Y.Z-firefox.zip).
   Full instructions: README.md, section "Build instructions for Mozilla reviewers".
   ```

   Click *Continue* and finish any remaining fields.
7. **Wait for signing**: the page shows *Version Signature Pending*; click
   *Go to My Submissions*. Mozilla emails you when the file is signed
   (usually minutes, up to 24 hours; longer if picked for manual review).
8. **Download the signed `.xpi`**: open the link in the email, or open the
   add-on under *My Add-ons* in the Developer Hub. Under the latest version
   click *View All* (the *Manage Status & Versions* page), pick the version,
   and right-click its file link → *Save Link As…*. The file name ends in
   `.xpi`. Do not commit it to git.
9. **Install**: in Firefox open `about:addons`, click the gear icon →
   *Install Add-on From File…*, and pick the `.xpi` (or drag the `.xpi` onto
   a Firefox window). Confirm the permission prompt (it says no data is
   collected). If a temporary copy from `about:debugging` is loaded, remove it
   or restart Firefox first, and check the settings afterwards: settings from
   a temporary load may not carry over.
10. **Grant permissions**: open the extension settings and click *Grant
    permission* if the backend address needs it (as for the temporary load).
11. **Verify it is permanent**: restart Firefox. The extension is still listed
    in `about:addons` (not under `about:debugging` temporary extensions), its
    toolbar button works, and the settings page shows the expected version.

### Upgrading to a new version

1. Make the release as described in [Versions and releases](#versions-and-releases)
   (new version number, changelog entry, tests, build, zips, `check:release`).
2. In the Developer Hub open the add-on and choose *Upload New Version* (not
   *Submit a New Add-on*: a new add-on with the same id is refused). Upload
   the new `-firefox.zip`, answer the source-code question with the new
   `-sources.zip`, and wait for signing as in steps 5-8 above.
3. Install the new signed `.xpi` the same way (step 9). Firefox upgrades the
   installed add-on in place because the id is the same; the settings
   (stored with `browser.storage`) are kept. The version on the settings page
   shows the new number. Exception: the upgrade from 0.3.x to 0.4.0 changes
   the id, see [Migrating to 0.4.0](#migrating-to-040).

With the release workflow, steps 1-2 happen on GitHub: push the release
commit and tag, then download the signed `.xpi` from the GitHub Release
(asset `moobox-lm-X.Y.Z-firefox-signed.xpi`). Upload by hand only when the
workflow could not (no AMO secrets, or a failed signing job); then attach
the signed `.xpi` to the GitHub Release for the tag (`vX.Y.Z`) yourself so
it can be downloaded again later.

<a id="migrating-to-040"></a>

### Migrating from `lm-civitai-private@local` (0.3.x) to `moobox-lm@local` (0.4.0)

Version 0.4.0 changes the Firefox add-on id to match the product name. For
Firefox and AMO that is a **different add-on**:

- The installed signed 0.3.x is not upgraded; Firefox installs 0.4.0 next to
  it.
- Settings are stored per add-on id (`browser.storage`) and do not carry
  over: enter the backend address and options again.
- On AMO, 0.4.0 is a **new add-on**. Its first version is submitted by hand
  (the release workflow cannot sign a version of an add-on that does not
  exist yet; see [First submission of a new add-on
  id](#first-submission-of-a-new-add-on-id)).
- **Chrome / Edge are unaffected**: the id is Firefox-only; load or update
  the Chrome build as before, settings are kept.

Steps for the maintainer (once, for 0.4.0):

1. **Turn on first-submission mode**: *GitHub repo > Settings > Secrets and
   variables > Actions > Variables > New repository variable*, name
   `AMO_FIRST_SUBMISSION`, value `true`.
2. **Push the release commit and the tag**: `git push && git push origin
   v0.4.0`. The release workflow builds and tests, publishes the GitHub
   Release *MooBox LM 0.4.0* with the three zips, the credential check
   passes with the notice *does not exist yet: this will be a first
   submission* (the credentials are still verified), and the signing job is
   **skipped** (a notice in the run summary says so).
3. **Download** `moobox-lm-0.4.0-firefox.zip` and
   `moobox-lm-0.4.0-sources.zip` from the release (repository page >
   *Releases* > *MooBox LM 0.4.0*).
4. **Submit by hand**: in the Developer Hub
   (<https://addons.mozilla.org/developers/>) click *Submit a New Add-on* >
   **On your own** > *Continue*, upload `moobox-lm-0.4.0-firefox.zip`, wait
   for the validator, select Firefox desktop. Source code: **Yes**, upload
   `moobox-lm-0.4.0-sources.zip`. Paste `store/amo-reviewer-notes.txt` as
   the notes to the reviewer and the `## [0.4.0]` section of
   `CHANGELOG.md` as the release notes (as in [First
   install](#first-install), steps 4-7).
5. **Wait for approval**, then download the signed `.xpi` (First install,
   step 8) and attach it to the GitHub Release `v0.4.0` (*Edit* > drop the
   file) so it can be downloaded again later.
6. **Install** the signed `.xpi` in Firefox (`about:addons` > gear icon >
   *Install Add-on From File…*). It appears **next to** the old add-on.
7. **Re-enter the settings** in the new add-on (backend address, options;
   *Grant permission* if asked) and check *Test connection*. The old
   add-on's settings page shows the old values if you need to look them up.
8. **Remove the old extension**: `about:addons` > the old 0.3.x entry >
   *Remove*.
9. **Turn off first-submission mode**: delete the `AMO_FIRST_SUBMISSION`
   variable (or set it to `false`), so later releases are verified and
   signed normally. Left on, the next release's credential check fails with
   *already exists on AMO, but first-submission mode is on*.
10. Optional: disable the old add-on on AMO (Developer Hub > *My Add-ons* >
    the old add-on > *Manage Status & Versions*). No release uses it any
    more.

From 0.4.1 on, new versions go to the new add-on as usual: a pushed tag
signs them through the workflow (or *Upload New Version* by hand), and
Firefox upgrades the 0.4.0 install in place.

## Build instructions for Mozilla reviewers

The submitted add-on is built from the sources zip with open-source tools
only. No remote code is loaded at runtime, there are no analytics or
telemetry. The extension's own requests go only to the LoRA Manager backend
address the user configures (default `http://127.0.0.1:8188`); its content
script runs on civitai.com, civitai.red and civitai.green pages.

- **Environment**: any OS that runs Bun (built here on Windows 11; Linux and
  macOS work the same way). Node.js and npm are not needed.
- **Tools**: [Bun](https://bun.sh) 1.4.4 (`bun --version`). Install it with
  `curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.4"` (Linux/macOS) or
  see <https://bun.sh/docs/installation>. Dependencies (WXT 0.21, TypeScript,
  Vite) come from `bun.lock`.
- **Steps** (in the unpacked sources zip):

  ```bash
  bun install --frozen-lockfile   # exact versions from bun.lock; also runs `wxt prepare`
  bun run zip:firefox             # type-check, build and zip for Firefox (MV3)
  ```

- **Output**: the unpacked add-on is `.output/firefox-mv3/`, the zip is
  `.output/moobox-lm-X.Y.Z-firefox.zip` (X.Y.Z is the
  version in `package.json`). `bun run build:firefox` builds only the folder.
- **Source layout**: `src/` (extension code), `public/icon/` (icons: PNGs pre-rendered from `src/lib/logo.ts` by
  `bun run icons` and committed; the build copies them unchanged), `config/manifest.ts` (manifest
  fields), `wxt.config.ts` (WXT build config). The code is bundled and
  minified by WXT/Vite; there is no obfuscation.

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
- **LoRA Manager interface**: *Automatic* (default), *Modern (/lm-ui/)* or
  *Classic (/loras)*. Decides which LoRA Manager web UI the links in the
  popup, on the settings page and in the model panel open. *Automatic* uses
  the modern UI when the backend serves `/lm-ui/`, else the classic pages.
  The background checks this with one small read-only `GET <backend>/lm-ui/`
  (cached for 5 minutes, 30 s when the backend did not answer; *Test
  connection* checks again). A backend without the route (404, older
  LoRA Manager) or with an unbuilt UI (503) always gets the classic links,
  also when *Modern* is selected, so the links never break. The status line
  under the setting says what was detected.

  | Button | Modern UI | Classic UI |
  | --- | --- | --- |
  | *Library* / *Open library* | `/lm-ui/loras` | `/loras` |
  | *LM ⚙* / *LoRA Manager settings* | `/lm-ui/settings` (Downloads tab: parallel queue downloads, templates; Library & folders tab: default folders) | `/loras`, then the gear icon at the top right (*General > Downloads*, *Library > Default Roots*, *Organization*) |
  | *Organize* / *Auto organize* | `/lm-ui/loras`, then *Tools* in the toolbar > *Organize…* (no own route) | `/loras`, then *Bulk*, select models (Ctrl+A), right-click, *Auto-Organize Selected* |
  | *Downloads page* | `/lm-ui/downloads` | not shown |
  | *Open in LoRA Manager* (model panel) | `/lm-ui/<library>?open=<file_path>`, else `/lm-ui/<library>?q=<name>` or `/lm-ui/search?q=<name>` | `/<library>` |

  Links only open tabs; no extra permission is needed.

## Versions and releases

The version lives in `package.json`; WXT copies it into the `version` field of
both manifests (Chrome and Firefox) at build time, and the zip file names carry
it. Changes are recorded in [CHANGELOG.md](CHANGELOG.md) (Keep a Changelog,
newest first). Tests keep the two in sync: `package.json` must be valid SemVer
and equal the newest released entry in the changelog, entries must be in
strictly descending order, and `src/` must not hard-code a version.

**Policy**: [Semantic Versioning](https://semver.org), currently in the 0.x
phase. New user-visible behaviour (a feature, a new message, a new setting) is
a minor bump (0.2.0 → 0.3.0); fixes, docs and tests only are a patch bump
(0.2.0 → 0.2.1). Keep `version` numeric (`x.y.z`): Chrome accepts only one to
four dot-separated integers.

**Where the version is shown**: under the heading of the settings page and
next to *All settings* in the popup (both read it from the manifest at
runtime). The browser also shows it: `chrome://extensions` (Chrome / Edge)
lists it on the extension card, and Firefox shows it in
`about:debugging#/runtime/this-firefox` and `about:addons`.

**Release checklist** (maintainers and agents):

1. Move the entries under `## [Unreleased]` in `CHANGELOG.md` into a new
   `## [X.Y.Z] - YYYY-MM-DD` section (keep an empty `[Unreleased]` on top)
   and update the compare links at the bottom.
2. Set `"version": "X.Y.Z"` in `package.json`.
3. `bun run test && bun run build && bun run build:firefox`; check that
   `.output/chrome-mv3/manifest.json` and `.output/firefox-mv3/manifest.json`
   show the new version.
4. Commit both files as `chore(release): vX.Y.Z`.
5. Tag that commit: `git tag -a vX.Y.Z -m "vX.Y.Z"` (annotated).
6. `bun run zip && bun run zip:firefox`; the zips in `.output/` are named
   with the version
   (`moobox-lm-X.Y.Z-chrome.zip`,
   `moobox-lm-X.Y.Z-firefox.zip` and
   `moobox-lm-X.Y.Z-sources.zip`).
7. `bun run check:release`: it must print *ready for AMO* (package.json
   equals the newest changelog entry, both manifests carry the version, the
   Firefox manifest keeps the add-on id, `data_collection_permissions` and
   `strict_min_version` 140+, and the three zips exist).
8. Push the commit and the tag: `git push && git push origin vX.Y.Z`. The
   [release workflow](#automated-releases-github-actions) then checks the tag
   again, creates the GitHub Release with the three zips and the changelog
   section, submits the Firefox build to AMO and attaches the signed `.xpi`
   to the release. Steps 3, 6 and 7 are a local preview of what the workflow
   checks (recommended, not required). For the first version of a new
   add-on id (0.4.0) set the repository variable `AMO_FIRST_SUBMISSION` to
   `true` before pushing: the workflow then skips signing and you submit by
   hand (see [Migrating to 0.4.0](#migrating-to-040)); delete the variable
   afterwards.
9. Firefox signing: download `moobox-lm-X.Y.Z-firefox-signed.xpi` from the
   GitHub Release and install it (see [Upgrading to a new
   version](#upgrading-to-a-new-version)). Fallback when the workflow did not
   sign it: upload the `-firefox.zip` and the `-sources.zip` from step 6 to
   AMO by hand as a new version of the unlisted add-on (for a new add-on id:
   *Submit a New Add-on*, as in the migration steps). AMO never accepts the
   same version number twice, so a rejected upload needs a new patch
   release. Do not commit the `.xpi`.

Between releases, note every user-visible change under `## [Unreleased]` in
the same commit as the change.

## Automated releases (GitHub Actions)

Two workflows in `.github/workflows/` take over the repetitive parts of a
release. They run on GitHub (Ubuntu, Bun 1.4.4). The manual steps in
[Versions and releases](#versions-and-releases) and [Install in Firefox
permanently](#install-in-firefox-permanently-signed-xpi) remain valid as a
fallback.

**`ci.yml` (CI)**: on every push to `main` and every pull request:
`bun install --frozen-lockfile`, `bun run test` (including the
version/changelog consistency tests and the workflow tests),
`bun run build`, `bun run build:firefox`, and a check that both built
manifests carry the `package.json` version. Read-only token, no secrets; a
newer push to the same branch cancels the older run.

**`release.yml` (Release)**: on a pushed tag `vX.Y.Z`, or by hand (*Run
workflow*). Jobs:

1. **Build and verify**: checks out the tag, verifies that the tag equals
   `v` + the `package.json` version and the newest `CHANGELOG.md` entry
   (`scripts/verify-tag.ts`), runs the tests, builds and zips both targets,
   runs `bun run check:release`, extracts the version's changelog section
   (`scripts/release-notes.ts`) and keeps the three zips and the notes as the
   workflow artifact `release-files` (30 days).
2. **GitHub Release**: creates the release *MooBox LM X.Y.Z* for the tag
   with the three zips and the changelog section as text. Re-running it
   replaces the zips of an existing release.
3. **Check AMO credentials (read-only)**: see [Verify your AMO
   credentials](#verify-your-amo-credentials). A real release stops here,
   before anything is submitted, when the credentials are wrong, the add-on
   is not found or the version already exists on AMO.
4. **Sign on AMO (unlisted)**: unpacks the released Firefox zip and submits
   it with Mozilla's `web-ext sign` (pinned version, `--channel unlisted`)
   as a new version of the existing add-on (the id comes from the manifest),
   with the sources zip (`--upload-source-code`), the reviewer notes from
   `store/amo-reviewer-notes.txt` and the changelog section as release notes
   (`--amo-metadata`, built by `scripts/amo-metadata.ts`). It waits up to
   60 minutes for the signed file, attaches it to the GitHub Release as
   `moobox-lm-X.Y.Z-firefox-signed.xpi` and keeps it as the workflow
   artifact `signed-xpi` (90 days).

Jobs 2 and 4 run only for a real release: a tag push, or *Run workflow*
with `dry_run` off and `ref` set to an existing tag (to redo a release whose
run failed before the AMO submission). Job 3 runs for every real release and
for manual runs with `check_amo` on. Without the AMO secrets, jobs 3 and 4
finish with a notice instead of failing, and you sign by hand as before. In
first-submission mode (repository variable `AMO_FIRST_SUBMISSION` = `true`,
or the `new_addon` input of a manual run) job 3 accepts an add-on that does
not exist on AMO yet and job 4 is skipped; see [First submission of a new
add-on id](#first-submission-of-a-new-add-on-id).

**Security**: both workflows default to a read-only token; only the GitHub
Release and signing jobs may write repository contents (release assets).
Nothing runs with secrets for pull requests (no `pull_request_target`; the
CI workflow has no secrets). The AMO secrets are read only by the two AMO
jobs, only in the `env:` of the step that needs them, and reach `web-ext` as
`WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` (never on a command line, never
printed; GitHub also masks them in logs). Workflow inputs and the tag name
reach scripts only through environment variables, the checkout does not
keep the token, and all actions are pinned to a full commit SHA.
`tests/workflows.test.ts` checks these rules.

### Release flow

1. Move the `[Unreleased]` entries in `CHANGELOG.md` into
   `## [X.Y.Z] - YYYY-MM-DD`, update the compare links and set
   `"version": "X.Y.Z"` in `package.json` (steps 1-2 of the [release
   checklist](#versions-and-releases)).
2. `bun run test` locally (optional, quick).
   Only for the first version of a new add-on id: set the repository
   variable `AMO_FIRST_SUBMISSION` to `true` now (see [Migrating to
   0.4.0](#migrating-to-040)); otherwise make sure it is unset or `false`.
3. Commit as `chore(release): vX.Y.Z` and tag it:
   `git tag -a vX.Y.Z -m "vX.Y.Z"` (annotated).
4. Push both: `git push && git push origin vX.Y.Z`. The workflows do the
   rest.
5. Watch *Actions > Release*. With required reviewers on the `amo`
   environment, approve the waiting AMO jobs (see below).
6. Download `moobox-lm-X.Y.Z-firefox-signed.xpi` from the release (repository
   page > *Releases*) and install it as in [Upgrading to a new
   version](#upgrading-to-a-new-version).

### One-time setup

1. **Actions enabled**: *GitHub repo > Settings > Actions > General >
   Actions permissions*: allow actions (*Allow all actions and reusable
   workflows*, or allow at least `actions/checkout`, `actions/setup-node`,
   `actions/upload-artifact`, `actions/download-artifact` and
   `oven-sh/setup-bun`). Private repositories spend the account's included
   Actions minutes (*Settings > Billing and plans*): a CI run takes a few
   minutes, a release up to about an hour when Mozilla is slow to sign.
2. **AMO API credentials**: sign in at
   <https://addons.mozilla.org/developers/> with the account that owns the
   add-on, open *Tools > Manage API Keys*
   (<https://addons.mozilla.org/developers/addon/api/key/>) and generate
   credentials. You get a **JWT issuer** (like `user:12345:67`) and a **JWT
   secret**. Copy them straight into the next step; do not store them in
   files, chats or the repository.
3. **Repository secrets**: *GitHub repo > Settings > Secrets and variables >
   Actions > New repository secret*: `AMO_JWT_ISSUER` with the JWT issuer,
   then `AMO_JWT_SECRET` with the JWT secret.
4. **`amo` environment** (optional approval gate): *GitHub repo > Settings >
   Environments > New environment*, name `amo`. To approve every AMO run by
   hand, tick *Required reviewers* and add yourself. Every job that uses the
   environment then waits for approval: in a release the credential check
   and the signing job (two approvals), in a manual run with `check_amo` the
   credential check. Only these two jobs use the environment, so the build
   and the GitHub Release never wait. (The two secrets can also be stored as
   environment secrets of `amo` instead of repository secrets; then no other
   job can read them at all.)
5. **Dry run** before the first real release: *Actions > Release > Run
   workflow*, branch `main`, `dry_run` on, `check_amo` on. It builds and
   checks everything and verifies the AMO credentials, without a GitHub
   Release or AMO submission.

### Verify your AMO credentials

*Actions > Release > Run workflow* with `dry_run` on and `check_amo` on
(leave `ref` empty to use the selected branch). The job *Check AMO
credentials (read-only)* runs `scripts/amo-check-credentials.ts`, which only
reads: it signs a one-minute token with the secrets and calls

- `GET https://addons.mozilla.org/api/v5/accounts/profile/`: are the
  credentials valid?
- `GET https://addons.mozilla.org/api/v5/addons/addon/<add-on id>/versions/?filter=all_with_unlisted`:
  is this account an author of the add-on, and which versions exist?

It never uploads anything, never creates a version and so never uses up a
version number. The log shows only HTTP status codes, the add-on id and the
existing version numbers (never the secrets, the token or response
contents). Reading the result:

- *credentials OK*, *found*, the version list and *X.Y.Z is not on AMO
  yet*: ready for a real release of X.Y.Z.
- `HTTP 401` / `HTTP 403` on the profile check: the issuer or secret is
  wrong (generate new credentials and update both secrets).
- `HTTP 401` / `HTTP 403` on the add-on: the credentials belong to an
  account that is not a developer of the add-on.
- `HTTP 404` on the add-on: the id from `config/manifest.ts` does not exist
  on AMO or is not visible to the account (see the next section). In
  first-submission mode this is expected: a notice *does not exist yet: this
  will be a first submission* instead of a failure.
- *already exists on AMO, but first-submission mode is on*: the
  `AMO_FIRST_SUBMISSION` variable (or `new_addon`) was left on after the
  first submission: delete the variable (a failure in a real release, a
  warning in a dry run).
- *X.Y.Z already exists*: in a dry run only a warning, in a real release a
  failure: bump to the next patch version. Deleted versions are not visible
  to this check, but AMO still refuses their numbers.
- A notice *AMO check skipped*: the secrets are not set.

### First submission of a new add-on id

The workflow signs new versions of an existing add-on. The very first
version of a new id (after changing `GECKO_ID`, as in 0.4.0) is submitted
**by hand** in the Developer Hub: *Submit a New Add-on* > *On your own*
(unlisted), as in [First install](#first-install) and [Migrating to
0.4.0](#migrating-to-040). After that, tag pushes handle every new version.

A tag push has no inputs, so the release workflow reads the **repository
variable `AMO_FIRST_SUBMISSION`** (*Settings > Secrets and variables >
Actions > Variables*). With the value `true` (first-submission mode; the
`new_addon` input of *Run workflow* does the same for manual runs):

- the build job adds a notice *First AMO submission* with the manual steps;
- the credential check still verifies the credentials (profile call), and
  accepts a `404` for the add-on with the notice *does not exist yet: this
  will be a first submission*; an add-on that does exist fails a real
  release (the variable was left on) and is a warning in a dry run;
- the signing job is **skipped**; the GitHub Release with the zips is
  published as usual, so you upload its `-firefox.zip` and `-sources.zip`
  by hand.

Unset or `false` (the normal state): a missing add-on fails the credential
check, and so blocks the signing job. Delete the variable right after the
first submission. (`web-ext sign` submits through AMO's
`PUT /api/v5/addons/addon/{guid}/`, which according to the AMO API docs
would create a new add-on as well; that path is untested, so the workflow
does not use it.)

### When Mozilla rejects or takes long

- **A version number can be submitted to AMO only once**, also after a
  rejection or deletion. A failed or rejected signing therefore means: fix
  the problem, bump to the next patch version, add a changelog entry and
  release again. Do not move or re-push the tag.
- **Version already exists**: the credential check (or the signing job)
  fails with *already exists*: bump the patch version.
- **Validation errors**: the signing job fails with *AMO validation failed*
  and the validator's messages in the log. Fix the problem and release a new
  patch version.
- **Slow approval / manual review**: unlisted versions are usually signed
  within minutes, but Mozilla may hold one for manual review (hours or
  days). After 60 minutes the job fails with *Signing not finished in time*;
  the version stays submitted. Do **not** re-run the signing job (a second
  submission of the same version fails). Wait for Mozilla's email, download
  the signed `.xpi` from the Developer Hub (*My Add-ons* > the add-on >
  *Manage Status & Versions*) and attach it to the GitHub Release by hand
  (*Releases* > the release > *Edit* > drop the file).
- **Failures before the submission** (build, GitHub Release, credential
  check): re-running the failed jobs is safe. If you are not sure whether an
  upload reached AMO, look at the add-on's versions in the Developer Hub (or
  run the credential check) before re-running the signing job.

## Branding

**Name**: MooBox LM (manifest `name`, toolbar title, popup header, settings
page). Short labels such as the `+ LM` card button stay. The Firefox add-on
id (`GECKO_ID` in `config/manifest.ts`) follows the product name since 0.4.0
(a one-time change that made a new add-on; see [Migrating to
0.4.0](#migrating-to-040)).

**Logo**: a cow face in a box. The cow's square head *is* the box (a library
you put models in), so the MooBox pun sits in the silhouette: side ears and
short horns on top, two eyes, and a muzzle panel with two nostrils. It
replaces the 0.3.0 horned box, which was hard to read, and less so the
smaller it got. The mark is drawn on a 12x12 pixel grid, one unit per pixel
of the 16 px toolbar icon, so its stems and holes land on whole pixels at 16,
32, 48, 96 and 128 px; at 16 px the square head, the horns and the muzzle
with its nostrils still read as a cow face. It is one flat shape in one
colour (even-odd fill: the eyes and the muzzle panel are holes), so it works
on any accent and as a favicon. The popup header and the settings page show
the same mark, inlined from `src/lib/logo.ts`, in a 32 px tile with a 24 px
glyph (two pixels per grid unit).

- `assets/logo-mark.svg`: the mark alone, `fill="currentColor"`,
  `fill-rule="evenodd"`, 32x32 `viewBox`, no size. Use it wherever the
  colour comes from the context (for example LoRA Manager's header tile:
  `bg-accent` + `text-on-accent`).
- `assets/logo-tile.svg`: the app tile, the mark in white with its glyph at
  75% of the tile (24 of 32 units, a 2 px margin at 16 px) on a rounded
  square with radius 6 of 32 in the default accent.
- `public/icon/{16,32,48,96,128}.png`: the tile as extension icons
  (`icons` and `action.default_icon` in both manifests).

Geometry: grid point `p` (0..12) maps to the 32 grid as `u = 2 + p * 7/3`,
so the glyph spans 2..30. In grid units the head is x 2-10 and y 2.4-12
(bottom corners 1.5), the ears reach x 0 / 12 around y 5, the horn tips
are at (0.8, 0.2) / (11.2, 0.2), the eyes are 1.2 wide at y 5, and the muzzle
panel is x 3-9, y 7.6-11 with the nostrils at y 9.3. The mark, for inlining
in other projects:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="currentColor" fill-rule="evenodd"><path d="M16 7.6H20.667C22.067 5.5 24.4 3.4 28.133 2.467C28.133 5.733 27.2 8.3 25.333 9.933V11.8C27.667 10.867 30 11.8 30 14.133C30 16.467 27.667 17.4 25.333 16.7V26.5Q25.333 30 21.833 30H10.167Q6.667 30 6.667 26.5V16.7C4.333 17.4 2 16.467 2 14.133C2 11.8 4.333 10.867 6.667 11.8V9.933C4.8 8.3 3.867 5.733 3.867 2.467C7.6 3.4 9.933 5.5 11.333 7.6ZM11.8 19.733H20.2Q23 19.733 23 22.533V24.867Q23 27.667 20.2 27.667H11.8Q9 27.667 9 24.867V22.533Q9 19.733 11.8 19.733ZM12.5 21.95C13.272 21.95 13.9 22.734 13.9 23.7C13.9 24.666 13.272 25.45 12.5 25.45C11.728 25.45 11.1 24.666 11.1 23.7C11.1 22.734 11.728 21.95 12.5 21.95ZM19.5 21.95C20.272 21.95 20.9 22.734 20.9 23.7C20.9 24.666 20.272 25.45 19.5 25.45C18.728 25.45 18.1 24.666 18.1 23.7C18.1 22.734 18.728 21.95 19.5 21.95ZM12.5 12.267C13.272 12.267 13.9 12.894 13.9 13.667C13.9 14.439 13.272 15.067 12.5 15.067C11.728 15.067 11.1 14.439 11.1 13.667C11.1 12.894 11.728 12.267 12.5 12.267ZM19.5 12.267C20.272 12.267 20.9 12.894 20.9 13.667C20.9 14.439 20.272 15.067 19.5 15.067C18.728 15.067 18.1 14.439 18.1 13.667C18.1 12.894 18.728 12.267 19.5 12.267Z"/></svg>
```

**Colours**: from the LoRA Manager modern UI's default theme
(`ui/src/themes/default-light.css` in the LoRA Manager fork):
`--lm-color-accent` `#4f46e5` for the tile, `--lm-color-on-accent`
`#ffffff` for the mark, `--lm-radius-sm` (6 px on a 32 px tile) for the
corners. Other themes change the accent; the mark follows `currentColor`.

**Regenerate** after changing the mark or the colours in `src/lib/logo.ts`
(the single source: path, glyph box, 75% placement, colours): `bun run icons`
rewrites both SVGs and the PNGs (`scripts/make-icons.ts`; the icon is drawn
by `scripts/icon-render.ts` with the dependency-free rasterizer
`scripts/raster.ts`, so no image library or native code is needed). Every
size uses the same placement; the grid makes the small sizes crisp without
pixel snapping. Commit the results; builds use the committed files. Tests
pin the mark, check that the SVG files match `src/lib/logo.ts`, that every
committed PNG equals a fresh render, and that the 16 px icon is symmetric
with its glyph inside the 12 px box.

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
| *LoRA Manager blocked the request as cross-site* | HTTP 403 `csrf_blocked` from LoRA Manager's request guard, see below. |
| *LoRA Manager refuses this hostname (Host not allowed)* | HTTP 403 `host_not_allowed`: the address uses a hostname LoRA Manager does not allow. Use the IP address (e.g. `127.0.0.1:8188`) in the settings, or add the hostname to LoRA Manager's `allowed_hosts` setting (env `LORA_MANAGER_ALLOWED_HOSTS`, comma-separated; an environment variable takes effect after a ComfyUI restart). See *Host check*. |
| *LoRA Manager responded with an error (HTTP 5xx)* | The backend answered with an error; the ComfyUI console has the details. |
| *Civitai is rate limiting LoRA Manager (HTTP 429)* | Civitai's rate limit; wait a minute. The queue worker continues on its own after the cooldown. |
| *This LoRA Manager version doesn't support …* | HTTP 404: the endpoint is missing (e.g. the download queue needs the fork build). |
| *LoRA Manager sent an unexpected response* | Not JSON or an unexpected shape; is the address really ComfyUI with LoRA Manager? |
| 403 (empty page) when opening a LoRA Manager page | ComfyUI's own origin check rejects navigations with `Sec-Fetch-Site: cross-site`, which Chrome sends for a link followed from an extension page or from civitai.com. Use the extension's links and buttons (they open the tab through the browser, not as a cross-site navigation) or type the URL. Right-click > *Open link in new tab* on a popup link bypasses that and can still 403. See below. |

- **HTTP 403**: ComfyUI's origin check rejected the request. That check
  rejects *any* request (GET included) with `Sec-Fetch-Site: cross-site` or with
  an `Origin` header whose host differs from `Host` (e.g.
  `chrome-extension://…` or `moz-extension://…`). It therefore only works as
  long as the browser does not send such a header on GETs from the extension.
  If you still get a 403 (e.g. in Firefox), start ComfyUI with
  `--enable-cors-header`; that disables the origin check (the value only sets
  the `Access-Control-Allow-Origin` header).
- **HTTP 403 when opening a LoRA Manager page** (e.g. `/lm-ui/loras` from
  the popup): the same ComfyUI origin check, on a page navigation. In
  Chrome-based browsers following a link from an extension page or from
  civitai.com to `http://127.0.0.1:…` is a `Sec-Fetch-Site: cross-site`
  navigation, while a typed URL is `none`, which is why typing the same
  address works. The extension opens every LoRA Manager page through
  `browser.tabs.create` (click, Enter, ctrl/cmd-click and middle click on
  the popup links, the settings page buttons, *Open in LoRA Manager* on the
  model panel), which the browser treats as its own navigation.
  Right-click > *Open link in new tab* on a popup link cannot be
  intercepted and can still get the 403; click the link instead or type
  the URL. Starting ComfyUI with `--enable-cors-header` replaces the origin
  check with a CORS header middleware (ComfyUI's `server.py` installs one
  or the other), so it also removes this 403, at the cost of the
  cross-site protection.
- **HTTP 403 `csrf_blocked`** (*LoRA Manager blocked the request as
  cross-site*): LoRA Manager's request guard rejected a state-changing GET
  (download, queue or history action; see *Request guard* above). The
  browser sent the request without an extension `Origin` and with a
  `Sec-Fetch-Site` other than `none`/`same-origin`. Update LoRA Manager (the
  fork) and this extension, restart ComfyUI and reload the extension
  (`chrome://extensions` or `about:debugging`). Also check that the address
  in the settings is the ComfyUI server itself, not a reverse proxy that
  rewrites or strips the `Origin` / `Sec-Fetch-*` headers. The ComfyUI
  console logs the first block per origin (`py.utils.request_guard`) with
  the headers it saw.
- **"This backend has no queue worker"** in the popup: ComfyUI runs a
  LoRA Manager build without the server-side queue worker (e.g. upstream);
  switch to the fork and restart ComfyUI.
- **"LoRA Manager's queue worker is not running"**: the backend has the
  worker but its loop stopped (`worker.loop_running: false`); restart
  ComfyUI and check its console.
- **Ctrl+Shift+H** is also Firefox's shortcut for the history library; use the
  toggle in the settings there if needed.

## Structure

```
src/
  lib/            logo, api client, error classification, address normalization, URL parsing, Civitai origin, LM links, formatting, settings, messages, popup state machine, timeouts, sidebar anchor, extension version, types
  background/     queue (queue reads, actions, badge; no download starts), status-cache, lm-ui (/lm-ui/ probe, open in LoRA Manager)
  content/        model panel, card badges, styles
  entrypoints/    background, civitai.content, popup/, options/
config/manifest.ts  manifest fields (name, icons, permissions, Firefox add-on id, data consent, minimum Firefox version, zip names)
assets/           logo-mark.svg, logo-tile.svg (made by bun run icons)
public/icon/      extension icons 16-128 px (made by bun run icons)
scripts/          check-release (bun run check:release), make-icons + icon-render + raster (bun run icons), release workflow helpers (verify-tag, release-notes, amo-metadata, amo-check-credentials)
store/            amo-reviewer-notes.txt (AMO reviewer notes sent by the release workflow)
.github/workflows/  ci.yml, release.yml (see Automated releases)
tests/            vitest (address, URL parsing, Civitai origin, formatting, version state, card status, queue client, sidebar anchor, backend compatibility, request guard, LM links, version display, CHANGELOG.md consistency, manifest fields, release checks, release scripts, AMO credential check, workflow invariants, branding)
```
