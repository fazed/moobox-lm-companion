/** Styles for page-level card badges (namespaced, injected once). */
export const PAGE_CSS = `
.lm-ext-badge {
  /* Below Civitai's own top-left type/base-model chips (top 8px, 26px high)
     and clear of the menu/create buttons in the right column. */
  position: absolute; top: 42px; left: 8px; z-index: 5;
  display: inline-flex; align-items: center; gap: 4px;
  font: 600 11px/1 system-ui, sans-serif; color: #fff;
  padding: 3px 6px; border-radius: 10px; pointer-events: auto;
  background: rgba(0,0,0,.65); box-shadow: 0 1px 3px rgba(0,0,0,.4);
}
.lm-ext-badge[data-state="none"] .lm-ext-label { display: none; }
.lm-ext-badge[data-state="none"] { background: transparent; box-shadow: none; padding: 0; }
.lm-ext-badge[data-state="in-library"] { background: #2f9e44; }
.lm-ext-badge[data-state="downloaded-before"] { background: #5c7cfa; }
.lm-ext-badge[data-state="queued"], .lm-ext-badge[data-state="paused"] { background: #e8590c; }
.lm-ext-badge[data-state="downloading"] { background: #1971c2; }
.lm-ext-add {
  display: none; border: 0; cursor: pointer; font: 600 11px/1 system-ui, sans-serif;
  padding: 3px 6px; border-radius: 10px; background: #1971c2; color: #fff;
}
a:hover > .lm-ext-badge:is([data-state="none"], [data-state="downloaded-before"]) .lm-ext-add { display: inline-block; }
[data-lm-hidden="1"] { display: none !important; }
/* "Hide the Create button" setting: the content script marks the element and
   toggles the attribute on <html>; nodes are never removed (React owns them). */
html[data-lm-hide-create] [data-lm-create] { display: none !important; }
`;

/** Styles for the model-page panel (inside its shadow root). */
export const PANEL_CSS = `
:host { all: initial; }
:host([data-mode="inline"]) { display: block; width: 100%; }
.panel {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483000;
  width: 300px; box-sizing: border-box;
  font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #e6e6e6; background: #1a1b1e; border: 1px solid #373a40;
  border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.45);
}
.head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: pointer; user-select: none; }
.head b { flex: 1; font-size: 13px; }
.body { padding: 0 10px 10px; display: grid; gap: 8px; }
.collapsed .body { display: none; }
button {
  font: inherit; color: inherit; background: #25262b; border: 1px solid #373a40;
  border-radius: 6px; padding: 5px 8px;
}
[hidden] { display: none !important; }
.versions {
  list-style: none; margin: 0; padding: 0; max-height: 196px; overflow-y: auto; overscroll-behavior: contain;
  border: 1px solid #373a40; border-radius: 6px;
}
.versions li + li { border-top: 1px solid #373a40; }
.versions label { display: flex; align-items: center; gap: 8px; padding: 5px 8px; cursor: pointer; }
.versions input { margin: 0; flex: none; accent-color: #1971c2; cursor: pointer; }
.versions .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.versions li.current .name { font-weight: 600; }
.versions .badge { flex: none; font-size: 10px; padding: 1px 6px; }
.versions .bar { margin: 0 8px 6px 29px; }
.tools { display: flex; gap: 12px; font-size: 12px; }
button.link { background: none; border: 0; padding: 0; color: #4dabf7; cursor: pointer; }
button.link:hover { text-decoration: underline; }
.buttons { display: flex; gap: 6px; }
.buttons button { flex: 1; cursor: pointer; }
button.primary { background: #1971c2; border-color: #1971c2; color: #fff; }
button:disabled { opacity: .5; cursor: default; }
.badge { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 10px; background: #373a40; white-space: nowrap; }
.badge.in-library { background: #2f9e44; color: #fff; }
.badge.downloaded-before { background: #5c7cfa; color: #fff; }
.badge.queued, .badge.paused { background: #e8590c; color: #fff; }
.badge.downloading { background: #1971c2; color: #fff; }
.badge.offline { background: #c92a2a; color: #fff; }
.badge.loading { opacity: .75; }
.msg { font-size: 12px; color: #9aa0a6; }
.msg.err { color: #ff8787; }
.bar { height: 4px; background: #373a40; border-radius: 2px; overflow: hidden; }
.bar > div { height: 100%; background: #4dabf7; }

/* Inline in Civitai's sidebar: look like one of its cards. Mantine's CSS
   variables inherit into the shadow root and follow Civitai's light/dark
   theme; the literals are the dark-theme fallbacks. */
:host([data-mode="inline"]) .panel {
  position: static; width: 100%; z-index: auto; box-shadow: none; border-radius: 4px;
  font-family: var(--mantine-font-family, system-ui, -apple-system, 'Segoe UI', sans-serif);
  color: var(--mantine-color-text, #c1c2c5);
  background: var(--mantine-color-default, #25262b);
  border-color: var(--mantine-color-default-border, #373a40);
}
:host([data-mode="inline"]) .head { padding: 10px 16px; }
:host([data-mode="inline"]) .body { padding: 0 16px 16px; }
:host([data-mode="inline"]) button:not(.link) {
  background: var(--mantine-color-body, #1a1b1e);
  border-color: var(--mantine-color-default-border, #373a40);
  border-radius: 4px; padding: 7px 10px;
}
:host([data-mode="inline"]) button.primary {
  background: var(--mantine-color-blue-filled, #1971c2);
  border-color: var(--mantine-color-blue-filled, #1971c2); color: #fff;
}
:host([data-mode="inline"]) .badge:is(.none, .failed, .loading) {
  background: var(--mantine-color-default-border, #373a40);
}
:host([data-mode="inline"]) .versions,
:host([data-mode="inline"]) .versions li + li { border-color: var(--mantine-color-default-border, #373a40); }
:host([data-mode="inline"]) .versions { border-radius: 4px; background: var(--mantine-color-body, #1a1b1e); }
:host([data-mode="inline"]) button.link { color: var(--mantine-color-anchor, #4dabf7); }
:host([data-mode="inline"]) .msg { color: var(--mantine-color-dimmed, #9aa0a6); }
:host([data-mode="inline"]) .msg.err { color: var(--mantine-color-error, #ff8787); }
`;
