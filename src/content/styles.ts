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
:host { all: initial; color-scheme: inherit; }
:host([data-mode="inline"]) { display: block; width: 100%; }
/* Mantine's CSS variables inherit into the shadow root and follow Civitai's
   light/dark theme; the literals are the dark-theme fallbacks. */
.panel {
  --lm-text: var(--mantine-color-text, #c1c2c5);
  --lm-dimmed: var(--mantine-color-dimmed, #909296);
  --lm-bg: var(--mantine-color-default, #25262b);
  --lm-border: var(--mantine-color-default-border, #373a40);
  --lm-hover: var(--mantine-color-default-hover, #2c2e33);
  --lm-accent: var(--mantine-color-blue-filled, #1971c2);
  --lm-accent-hover: var(--mantine-color-blue-filled-hover, #1864ab);
  --lm-link: var(--mantine-color-anchor, #4dabf7);
  --lm-ok: var(--mantine-color-green-text, #51cf66);
  --lm-busy: var(--mantine-color-blue-text, #4dabf7);
  --lm-wait: var(--mantine-color-orange-text, #ff922b);
  --lm-error: var(--mantine-color-error, #ff6b6b);
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483000;
  width: 300px; box-sizing: border-box;
  font: 13px/1.4 var(--mantine-font-family, system-ui, -apple-system, 'Segoe UI', sans-serif);
  color: var(--lm-text); background: var(--lm-bg); border: 1px solid var(--lm-border);
  border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.35);
}
[hidden] { display: none !important; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; cursor: pointer; user-select: none; }
.head b { flex: 1; font-size: 14px; font-weight: 600; }
.body { padding: 0 12px 12px; display: grid; gap: 8px; }
.collapsed .body { display: none; }

.badge { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 10px; background: var(--lm-border); white-space: nowrap; }
.badge.in-library { background: #2f9e44; color: #fff; }
.badge.downloaded-before { background: #5c7cfa; color: #fff; }
.badge.queued, .badge.paused { background: #e8590c; color: #fff; }
.badge.downloading { background: #1971c2; color: #fff; }
.badge.offline { background: #c92a2a; color: #fff; }
.badge.loading { opacity: .75; }

/* Version list: flat rows, the hover background bleeds into the padding so
   the checkboxes line up with the header text. */
.versions {
  list-style: none; margin: 0 -6px; padding: 0;
  max-height: 168px; overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: thin; scrollbar-color: var(--lm-border) transparent;
}
.versions label {
  display: flex; align-items: center; gap: 8px;
  padding: 3px 6px; border-radius: 4px; cursor: pointer; min-height: 22px;
}
.versions label:hover { background: var(--lm-hover); }
.versions input { margin: 0; flex: none; width: 14px; height: 14px; accent-color: var(--lm-accent); cursor: pointer; }
.versions .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.versions li.current .name { font-weight: 600; }
.versions li[data-state="in-library"] .name { color: var(--lm-dimmed); }
.versions .state {
  flex: none; font-size: 11px; color: var(--lm-dimmed); white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.versions li[data-state="in-library"] .state { color: var(--lm-ok); font-size: 13px; }
.versions li[data-state="downloaded-before"] .state { font-size: 13px; }
.versions li[data-state="downloading"] .state { color: var(--lm-busy); }
.versions li:is([data-state="queued"], [data-state="paused"]) .state { color: var(--lm-wait); }
.versions li[data-state="failed"] .state { color: var(--lm-error); }

.tools { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; }
button {
  font: inherit; color: inherit; cursor: pointer;
  background: var(--lm-accent); border: 0; border-radius: 4px; padding: 6px 10px;
}
button.link { background: none; padding: 0; color: var(--lm-dimmed); }
button.link:hover { color: var(--lm-link); text-decoration: underline; }
button.primary { width: 100%; color: #fff; font-weight: 600; }
button.primary:not(:disabled):hover { background: var(--lm-accent-hover); }
button:disabled { opacity: .5; cursor: default; }

.msg { font-size: 12px; color: var(--lm-dimmed); }
.msg.err { color: var(--lm-error); }

/* Inline in Civitai's sidebar: look like one of its cards. */
:host([data-mode="inline"]) .panel { position: static; width: 100%; z-index: auto; box-shadow: none; border-radius: 4px; }
:host([data-mode="inline"]) .head { padding: 10px 16px; }
:host([data-mode="inline"]) .body { padding: 0 16px 16px; }
`;
