# MooBox LM Companion

Send models from [Civitai](https://civitai.com) to your own
[MooBox LM](https://github.com/fazed/comfyui-moobox) library with one click.

MooBox LM Companion is a small browser extension for Chrome, Edge and Firefox.
You keep browsing Civitai as usual; the companion adds a *Download* button to
model pages, shows which models you already have, and lets you follow your
downloads from the toolbar. The actual downloading is done by MooBox LM on your
own computer, not by the browser.

It works with **MooBox LM only** (a modified version of
[ComfyUI-Lora-Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) by
Will Miao), not with the original or other forks. It has no account, trial or
analytics, and collects no data.

## What it looks like

The toolbar popup, with a download in progress, two models waiting in the
queue and recent downloads in the history (example data):

![The MooBox LM Companion toolbar popup: connected to MooBox LM, one active download at 62 percent, two waiting downloads and three completed downloads in the history](docs/screenshots/popup.png)

## What you can do

**On a Civitai model page**
- Pick one or more versions of a model and add them to your download queue with
  one *Download* button.
- See at a glance whether a version is already in your library, was downloaded
  before, is queued, or is downloading.
- Open the model in MooBox LM straight from the page if you already have it.

**On Civitai lists and search results**
- Every model card shows a small badge: in your library, downloaded before,
  queued or downloading.
- Hover a card and press **+ LM** to queue it without opening the page.
- Optionally hide the models you already own (shortcut **Ctrl+Shift+H**), and
  hide Civitai's own *Create* button if it is in your way.

**In the toolbar popup**
- See what is downloading (with progress), what is waiting, and what finished.
- Pause, resume, cancel, retry, reorder or clear downloads, or pause the whole
  queue.
- Handy links to your MooBox LM library, settings and downloads page.
- If something is wrong (MooBox LM is not running, Civitai is rate limiting,
  the address is wrong), the popup says so in plain words instead of staying
  empty.

Downloads keep going when you close the browser: the queue lives in MooBox LM,
so waiting items start on their own as soon as a slot is free.

## Getting started

1. **Set up MooBox LM.** Install the
   [MooBox LM](https://github.com/fazed/comfyui-moobox) custom node pack in
   ComfyUI and restart ComfyUI.
2. **Install the extension** (see below).
3. **Open the settings** (the gear in the popup) and check the address of
   ComfyUI. The default `127.0.0.1:8188` is right for most setups; ComfyUI
   Desktop uses port `8000` (there is a button for it). Press *Test
   connection*.
4. **Go to a model on Civitai** (civitai.com, civitai.red or civitai.green) and
   use the new panel in the right-hand column.

### Install

The extension is not in a browser store. Get the latest build from the
project's [GitHub Releases](https://github.com/fazed/moobox-lm-companion/releases)
page, or build it yourself (see
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)).

- **Chrome / Edge**: open `chrome://extensions`, switch on *Developer mode*,
  choose *Load unpacked* and select the unzipped Chrome build.
- **Firefox** (version 140 or newer): open `about:addons`, click the gear icon,
  choose *Install Add-on From File…* and pick the signed `.xpi` from the
  release. Settings are kept when you install a newer version over it.

If the browser asks for permission to reach your MooBox LM address, say yes: it
is only used to talk to your own MooBox LM.

## Settings

Open them from the gear icon in the popup.

- **Address** of ComfyUI / MooBox LM (a port like `8000`, `host:port`, or a full
  address).
- **Panel and badges**: turn the model-page panel and the card badges on or off.
- **Hide models you already own** on Civitai lists.
- **Hide Civitai's Create button** on model pages (off by default).
- **Links in the popup**: open Civitai on the site you downloaded from
  (default), or always on a fixed one.

Where do the files go? Into the folders you set in MooBox LM's own settings;
the extension does not choose folders or file names.

## Privacy and permissions

- Talks only to the MooBox LM address you configure (by default your own
  computer) and reads Civitai pages to show its panel and badges.
- No analytics, no tracking, no remote code, no data collected.
- Needs access to the storage of its own settings, a timer for the toolbar
  badge, and the current tab when you open the popup (only to say whether the
  page is supported). It cannot see your other tabs.

## When something does not work

The popup and settings page tell you what is wrong. The usual causes:

| What you see | What to do |
| --- | --- |
| *Can't reach MooBox LM* / *Not connected* | Start ComfyUI, or fix the address in the settings. |
| *Waiting downloads will not start* / *queue worker is not running* | You are not using MooBox LM, or its queue stopped. Update MooBox LM and restart ComfyUI. |
| *Civitai is rate limiting MooBox LM* | Wait a minute; the queue continues on its own. |
| *Host not allowed* | The address uses a hostname MooBox LM does not trust. Use the IP address (`127.0.0.1:8188`), or add the hostname to MooBox LM's `allowed_hosts` setting. |
| *Blocked the request as cross-site* or a plain 403 | Update MooBox LM and the extension, restart ComfyUI and reload the extension. If it still happens, start ComfyUI with `--enable-cors-header`. |
| *This MooBox LM version doesn't support …* | MooBox LM is too old (or is another Lora Manager). Update it. |

On Firefox, **Ctrl+Shift+H** is also the shortcut for the history window; use
the toggle in the settings instead.

More detail on every message is in the troubleshooting section of
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## For developers and maintainers

Building from source, how the extension and MooBox LM work together, the
request guard, releases, signing for Firefox, branding and the code layout are
all in **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**. Changes per version are
in [CHANGELOG.md](CHANGELOG.md).

Quick start for building: install [Bun](https://bun.sh), then
`bun install`, `bun run build` (Chrome) or `bun run build:firefox`, and
`bun run test`.
