# Changelog

All notable changes to this extension are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
(0.x phase: new user-visible behaviour is a minor bump, fixes, docs and tests
only are a patch bump). See *Versions and releases* in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## [Unreleased]

### Changed

- README rewritten in plain language; the technical documentation moved to docs/DEVELOPMENT.md.
- README: popup screenshot showing light and dark mode.

## [0.5.0] - 2026-12-01

**Breaking**: the extension is renamed and works only with the MooBox LM
backend; upstream ComfyUI-Lora-Manager is no longer supported, and the
*LoRA Manager interface* setting is gone. The Firefox add-on id is unchanged,
so the signed `.xpi` upgrades 0.4.x in place and keeps its settings.

### Changed

- The extension is now **MooBox LM Companion** (manifest name, toolbar title,
  popup header, settings page); the backend it works with is **MooBox LM**,
  and all visible "LoRA Manager" wording now says MooBox LM. The Firefox
  add-on id, the zip file names, the storage keys and the backend API paths
  are unchanged.
- Logo tile: the MooBox LM web UI's favicon, the same outline box-with-ears
  mark in white filling a `#111111` tile, replaces the indigo tile of 0.4.2
  in the popup, on the settings page and as toolbar and store icons. The 16,
  32 and 48 px icons keep the pixel-snapped, thicker outline.
- The extension supports the MooBox LM backend only (not upstream
  ComfyUI-Lora-Manager). Links always open the MooBox LM web UI at `/lm-ui/`.
- The popup and the settings page use the MooBox LM web UI's look: its
  black / grey / white colours with the monochrome accent (light and dark),
  type sizes, radii, buttons and form fields. The Civitai card badges use the
  web UI's success, warning and info colours for in library, queued / paused
  and downloading.

### Removed

- The *LoRA Manager interface* setting (Automatic / Modern / Classic) and the
  `/lm-ui/` probe behind it. A stored `lmInterface` value is ignored and
  dropped the next time the settings are saved. The classic `/loras` pages
  were removed from the backend, so there is no fallback to them.

## [0.4.2] - 2026-11-28

### Changed

- New logo: the extension now uses the LoRA Manager modern UI brand mark (a
  box with two ear points and two eyes, a 24x24 outline glyph), replacing the
  filled box cow. The mark is monochrome `currentColor` with no colours of
  its own; the popup header and the settings page show it in white on the
  indigo tile, and the toolbar and store icons keep the indigo tile with a
  white glyph. The 16, 32 and 48 px icons draw the same shape larger, with a
  thicker outline and bolder eyes snapped to the pixel grid, so it stays
  legible on the toolbar.

### Internal

- The icon rasterizer (`scripts/raster.ts`) parses SVG arcs and strokes paths
  analytically (round joins and caps); `bun run icons` regenerates
  `assets/logo-mark.svg`, `assets/logo-tile.svg` and `public/icon/*.png` from
  the new mark. Tests pin the mark to `BrandMark.vue`, the small-icon pixel
  grid and the 16 px rendering.

## [0.4.1] - 2026-11-28

### Fixed

- A LoRA Manager on another computer (for example `http://192.168.1.20:8188`)
  can now be reached from Firefox. Firefox's default extension policy
  (`upgrade-insecure-requests`) rewrote the extension's `http://` requests to
  `https://`, which a plain-http backend cannot answer, so the popup showed
  "Can't reach LoRA Manager" (console: "CORS request did not succeed"). The
  manifest now sets Chrome's default policy without the upgrade. Loopback
  addresses were never affected.

## [0.4.0] - 2026-11-28

### Changed

- The Firefox add-on id is now `moobox-lm@local` (was
  `lm-civitai-private@local`), matching the product name. **Breaking for
  existing Firefox installs**: Firefox and addons.mozilla.org treat it as a
  new add-on, so the installed 0.3.x is not upgraded and its settings do not
  carry over. Install the new signed `.xpi` next to the old one, enter the
  backend address and options again, then remove the old extension (README:
  *Migrating from `lm-civitai-private@local` (0.3.x) to `moobox-lm@local`
  (0.4.0)*). Chrome and Edge are unaffected (the id is Firefox-only).

### Internal

- The release workflow supports the first submission of a new add-on id:
  with the repository variable `AMO_FIRST_SUBMISSION` set to `true` (or the
  `new_addon` input of a manual run) the AMO credential check still verifies
  the credentials but accepts an add-on that does not exist on AMO yet, and
  the signing job is skipped with a notice to submit the first version by
  hand from the GitHub Release assets. Left on for an add-on that already
  exists, a real release fails the check. Unset, nothing changes.

- GitHub Actions CI, release and AMO signing workflows. `ci.yml` tests and
  builds every push to `main` and every pull request. `release.yml` turns a
  pushed `vX.Y.Z` tag into a GitHub Release with the three zips and the
  changelog section, checks the AMO credentials read-only
  (`scripts/amo-check-credentials.ts`) and signs the Firefox build on AMO as
  an unlisted version with Mozilla's `web-ext sign`, attaching the signed
  `.xpi` to the release. Helper scripts `scripts/verify-tag.ts`,
  `scripts/release-notes.ts` and `scripts/amo-metadata.ts`, reviewer notes
  in `store/amo-reviewer-notes.txt`, and tests for the scripts and the
  workflows' security invariants (pinned actions, read-only defaults,
  secrets only in step `env:`). The README describes the setup and the new
  release flow. Nothing in the shipped extension changes.

## [0.3.1] - 2026-11-28

### Changed

- New MooBox LM logo and toolbar icons: a cow face in a box (the cow's
  square head is the box, with ears, short horns and a muzzle with two
  nostrils), designed on a 12x12 pixel grid to stay legible at 16 px. It
  replaces the 0.3.0 horned box. The popup header and the settings page show
  the new mark in a 32 px tile.

### Internal

- Icon generation: every icon size uses the same placement (glyph at 75% of
  the tile) instead of per-size snapping; `scripts/icon-render.ts` renders the
  icon, and tests check that every committed PNG equals a fresh render and
  that the 16 px icon is symmetric with its glyph inside the 12 px box.

## [0.3.0] - 2026-11-28

### Added

- Permanent install in regular Firefox: the extension can be signed by
  Mozilla as an unlisted (self-distributed) add-on on addons.mozilla.org. The
  README describes the upload, the source-code submission, downloading the
  signed `.xpi`, installing it and upgrading it, plus build instructions for
  Mozilla reviewers.
- `bun run check:release` checks a release before the AMO upload:
  `package.json` against the newest changelog entry, the version in both
  built manifests, the Firefox add-on id, `data_collection_permissions`,
  `strict_min_version` and the zip file names.

### Changed

- Renamed to **MooBox LM** (was *LM Civitai (private)*), with a new toolbar
  icon and logo: a box whose lid rises into two horns, white on the LoRA
  Manager default accent. The popup header and the settings page show the
  logo; the toolbar tooltip reads *MooBox LM: LoRA Manager downloads*. The
  zips are now named `moobox-lm-X.Y.Z-chrome.zip`, `-firefox.zip` and
  `-sources.zip`. The Firefox add-on id is unchanged.
- Firefox 140 or newer is required (`strict_min_version` 140.0, was 128.0):
  the first Firefox with built-in data collection consent, which AMO requires
  for new add-ons. The add-on id (`lm-civitai-private@local`) is unchanged.
  No automatic updates (`update_url`): the repository is private, so
  upgrades are manual.

### Internal

- `bun run icons` regenerates `assets/logo-mark.svg`, `assets/logo-tile.svg`
  and `public/icon/*.png` from `src/lib/logo.ts` with a dependency-free
  rasterizer; tests pin the name, the logo files, the icon sizes and the zip
  names.
- Manifest fields moved to `config/manifest.ts`; tests pin the Firefox add-on
  id, `data_collection_permissions`, the minimum version, that WXT takes the
  version from `package.json`, and that the Chrome manifest has no
  `browser_specific_settings`.

## [0.2.0] - 2026-11-28

### Added

- The settings page shows the installed extension version under its heading,
  and the popup shows it next to *All settings*; both read it from the
  manifest.
- Popup and settings page recognise LoRA Manager's request guard (HTTP 403
  `csrf_blocked`) and show *LoRA Manager blocked the request as cross-site*;
  a guarded action fails once without retries or fallback routes, and a
  multi-version *Download* stops after the first rejection.
- Popup and settings page recognise LoRA Manager's Host check (HTTP 403
  `host_not_allowed`) and show *LoRA Manager refuses this hostname (Host not
  allowed)*, handled like `csrf_blocked`. The settings page shows a hint under
  the address field when the address uses a hostname (`allowed_hosts` /
  `LORA_MANAGER_ALLOWED_HOSTS`).

### Fixed

- LoRA Manager links in the popup, the settings page buttons and *Open in
  LoRA Manager* in the model panel no longer get HTTP 403 from ComfyUI's
  origin check in Chrome-based browsers: they open through
  `browser.tabs.create` instead of a cross-site link navigation.

### Internal

- Version tracking: this changelog, a SemVer policy and a release checklist
  in the README; tests keep `package.json` and this file in sync.
- Static source tests read files with normalised line endings, so they pass
  on CRLF checkouts (`core.autocrlf=true`).
- Tests pin that no request carries a custom header (no CORS preflight).
- README: request guard and Host check sections, troubleshooting rows for
  `csrf_blocked`, `host_not_allowed` and the 403 when opening a LoRA Manager
  page.

## [0.1.0] - 2026-11-21

First complete build: a private Chrome MV3 and Firefox MV3 extension (WXT +
TypeScript) that connects civitai.com, civitai.red and civitai.green to the
ComfyUI LoRA Manager backend (fork with a server-side download queue).

### Added

- Backend queue integration: the extension adds downloads to LoRA Manager's
  queue and shows and controls them; the backend's queue worker starts them,
  also with the browser closed. A banner says when the backend has no queue
  worker or its worker loop is not running.
- Popup with active downloads (progress), waiting queue and history:
  pause, resume, cancel, remove, move to top or end, retry, clear, and
  *Pause queue* / *Resume queue*; badge counter on the toolbar icon; a stats
  line with active downloads against the worker's limit; notices for a paused
  queue and Civitai's rate-limit cooldown. Video previews show a still frame,
  with a placeholder for missing thumbnails.
- The popup always renders: *Connecting…*, the queue, or a notice naming the
  failure (no connection, background service not responding, 403 origin
  check, HTTP 5xx, missing endpoint, unexpected response, HTTP 429 rate
  limit) with the address, *Retry* and *Open settings*. On sites other than
  Civitai it notes that the page is not supported (via `activeTab`).
- Model page panel inline in Civitai's sidebar, styled like Civitai's own
  cards: a version checklist (several versions at once; hidden for
  single-version models), one *Download* button that appends to the queue in
  one batch, per-version status (In library, Previously downloaded, Queued,
  Downloading), version list read from the page and cached
  (stale-while-revalidate, waits for `retryAfter` on HTTP 429), and a floating
  fallback when no sidebar anchor is found.
- Status badges and a `+ LM` button on model cards; optionally hide cards
  already in the library (Ctrl+Shift+H).
- Optional hiding of Civitai's *Create* button on model pages.
- Links to LoRA Manager's web UI (*Library*, *LM settings*, *Organize*,
  *Downloads page*, *Open in LoRA Manager* in the model panel) with a
  *LoRA Manager interface* setting: Automatic (default), Modern (`/lm-ui/`)
  or Classic (`/loras`), detected with a read-only `GET /lm-ui/` probe.
- Settings page: backend address (port, `host:port` or URL, with presets for
  8188 and ComfyUI Desktop's 8000), *Test connection*, runtime host
  permission for non-local addresses, Civitai page options, and a *Domain for
  links in the popup* override (automatic, civitai.com, .red or .green).
  Popup quick toggles for the Civitai page options.
- English user interface throughout.
- Unit tests (vitest) and Bun-based builds for Chrome and Firefox.

[Unreleased]: https://github.com/fazed/moobox-lm-companion/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/fazed/moobox-lm-companion/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/fazed/moobox-lm-companion/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/fazed/moobox-lm-companion/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/fazed/moobox-lm-companion/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/fazed/moobox-lm-companion/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/fazed/moobox-lm-companion/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/fazed/moobox-lm-companion/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/fazed/moobox-lm-companion/releases/tag/v0.1.0
