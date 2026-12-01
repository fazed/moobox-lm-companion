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
/* MooBox LM web UI success / warning / info (light theme values: white text >= 6:1). */
.lm-ext-badge[data-state="in-library"] { background: #116b33; }
.lm-ext-badge[data-state="downloaded-before"] { background: #5c7cfa; }
.lm-ext-badge[data-state="queued"], .lm-ext-badge[data-state="paused"] { background: #9a4507; }
.lm-ext-badge[data-state="downloading"] { background: #1d5fa8; }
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

/* Tabler icons exactly as Civitai renders them (24x24, stroke 2, round caps),
   used as CSS masks so they take the current text colour. */
const ICON_DOWNLOAD = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2'/%3E%3Cpath d='M7 11l5 5l5 -5'/%3E%3Cpath d='M12 4l0 12'/%3E%3C/svg%3E")`;
const ICON_CIRCLE_CHECK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0'/%3E%3Cpath d='M9 12l2 2l4 -4'/%3E%3C/svg%3E")`;
/* Mantine's CheckIcon (the tick inside its Checkbox). */
const ICON_MANTINE_CHECK = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 7'%3E%3Cpath fill='%23000' fill-rule='evenodd' clip-rule='evenodd' d='M4 4.586L1.707 2.293A1 1 0 1 0 .293 3.707l3 3a.997.997 0 0 0 1.414 0l5-5A1 1 0 1 0 8.293.293L4 4.586z'/%3E%3C/svg%3E")`;

/**
 * Styles for the model-page panel (inside its shadow root).
 *
 * Values were measured on Civitai's own sidebar cards; see
 * docs/civitai-ui-reference.md. Mantine's CSS variables inherit into the
 * shadow root and follow Civitai's light/dark theme; the literal fallbacks are
 * the measured dark-theme values.
 */
export const PANEL_CSS = `
:host { all: initial; color-scheme: inherit; }
/* inline-size containment: long version names never widen the sidebar column. */
:host([data-mode="inline"]) { display: block; width: 100%; contain: inline-size; }
.panel {
  --lm-text: var(--mantine-color-text, #c1c2c5);
  --lm-dimmed: var(--mantine-color-dimmed, #8c8fa3);
  /* Card (Mantine Paper): default surface; border is gray-3 / dark-4. */
  --lm-bg: var(--mantine-color-default, #25262b);
  --lm-border: light-dark(var(--mantine-color-gray-3, #dee2e6), var(--mantine-color-dark-4, #373a40));
  --lm-hover: var(--mantine-color-default-hover, #2c2e33);
  --lm-radius: var(--mantine-radius-default, 4px);
  --lm-pad: var(--mantine-spacing-md, 16px);
  /* Checkbox: Mantine's input border (gray-4 / dark-4) and primary fill. */
  --lm-control: var(--mantine-color-default-border, #373a40);
  --lm-accent: var(--mantine-primary-color-filled, #1971c2);
  --lm-link: var(--mantine-color-anchor, #4dabf7);
  --lm-ok: var(--mantine-color-green-text, #69db7c);
  --lm-busy: var(--mantine-color-blue-text, #4dabf7);
  --lm-wait: var(--mantine-color-orange-text, #ffa94d);
  --lm-fail: var(--mantine-color-red-text, #ff8787);
  --lm-error: var(--mantine-color-error, #e03131);
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483000;
  width: 320px; box-sizing: border-box; overflow: hidden;
  font-family: var(--mantine-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji');
  font-size: var(--mantine-font-size-sm, 14px); line-height: var(--mantine-line-height-sm, 1.45);
  color: var(--lm-text); background: var(--lm-bg); border: 1px solid var(--lm-border);
  border-radius: var(--lm-radius);
  box-shadow: var(--mantine-shadow-md, 0 1px 3px rgba(0,0,0,.05), rgba(0,0,0,.05) 0 20px 25px -5px, rgba(0,0,0,.04) 0 10px 10px -5px);
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }

/* Header: a Card section like the native "Download" card's (10px 12px,
   14px/600 title, divider below), with the accordion chevron of "Details". */
.head {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 12px; cursor: pointer; user-select: none;
  border-bottom: 1px solid var(--lm-border);
}
.head b { flex: 1; min-width: 0; font-weight: 600; }
/* Mantine accordion chevron: points up while open, down when collapsed. */
.chevron {
  flex: none; display: flex; width: calc(1rem * var(--mantine-scale, 1)); height: calc(1rem * var(--mantine-scale, 1));
  color: var(--lm-text); transform: rotate(180deg); transition: transform .2s ease;
}
.chevron svg { display: block; width: 100%; height: 100%; }
.collapsed .chevron { transform: none; }
.collapsed .head { border-bottom: 0; }
.collapsed .body { display: none; }

/* State badge: Mantine "light" badge colours, Civitai's 4px badge radius. */
.badge {
  --bg: var(--mantine-color-gray-light, rgba(135,143,151,.15));
  --fg: var(--mantine-color-gray-light-color, #dee2e6);
  flex: none; height: 20px; padding: 0 8px; border: 1px solid transparent;
  border-radius: var(--mantine-radius-sm, 4px);
  font-size: 11px; font-weight: 700; line-height: 18px; letter-spacing: .25px;
  text-transform: uppercase; white-space: nowrap;
  color: var(--fg); background: var(--bg);
}
.badge.in-library {
  --bg: var(--mantine-color-green-light, rgba(64,192,87,.15)); --fg: var(--mantine-color-green-light-color, #8ce99a);
}
.badge.downloaded-before {
  --bg: var(--mantine-color-indigo-light, rgba(76,110,245,.15)); --fg: var(--mantine-color-indigo-light-color, #91a7ff);
}
.badge.queued, .badge.paused {
  --bg: var(--mantine-color-orange-light, rgba(253,126,20,.15)); --fg: var(--mantine-color-orange-light-color, #ffc078);
}
.badge.downloading {
  --bg: var(--mantine-color-blue-light, rgba(34,139,230,.15)); --fg: var(--mantine-color-blue-light-color, #74c0fc);
}
.badge.failed, .badge.offline {
  --bg: var(--mantine-color-red-light, rgba(250,82,82,.15)); --fg: var(--mantine-color-red-light-color, #ffa8a8);
}
.badge.loading { opacity: .75; }

/* Toolbar above the list: Mantine anchors (xs, underline on hover). */
.tools {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 6px 10px; border-bottom: 1px solid var(--lm-border);
  font-size: var(--mantine-font-size-xs, 12px); line-height: var(--mantine-line-height-xs, 1.4);
}
button.link {
  font: inherit; color: var(--lm-link); cursor: pointer;
  background: none; border: 0; border-radius: var(--lm-radius); padding: 2px 6px;
}
button.link:hover { text-decoration: underline; }
/* "Open in MooBox LM": a quiet text link under the Download button. */
.foot button.open-lm { justify-self: center; font-size: var(--mantine-font-size-xs, 12px); }
.foot button.open-lm[aria-busy="true"] { cursor: progress; color: var(--lm-dimmed); }

/* Version list: full-width rows with dividers, like the "Details" card rows
   (10px 16px, 1px divider). */
.versions {
  list-style: none; margin: 0; padding: 0;
  max-height: 220px; overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: light-dark(var(--mantine-color-gray-4, #ced4da), var(--mantine-color-dark-3, #5c5f66)) transparent;
}
.versions li + li { border-top: 1px solid var(--lm-border); }
.versions label {
  display: flex; align-items: center; gap: 12px;
  padding: 10px var(--lm-pad); cursor: pointer;
}
.versions label:hover { background: var(--lm-hover); }
.versions .name {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--lm-text);
}
.versions li.current .name { font-weight: 600; }
.versions li[data-state="in-library"] .name { color: var(--lm-dimmed); }
.versions .state {
  flex: none; display: inline-flex; align-items: center;
  font-size: var(--mantine-font-size-xs, 12px); color: var(--lm-dimmed); white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
/* Tabler icons in place of text: circle-check (in library, green) and
   download (downloaded before, dimmed like Civitai's stat icons). */
.versions li:is([data-state="in-library"], [data-state="downloaded-before"]) .state::before {
  content: ''; width: 16px; height: 16px; background: currentColor;
  -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat;
}
.versions li[data-state="in-library"] .state { color: var(--lm-ok); --icon: ${ICON_CIRCLE_CHECK}; }
.versions li[data-state="downloaded-before"] .state { --icon: ${ICON_DOWNLOAD}; }
.versions li[data-state="downloading"] .state { color: var(--lm-busy); }
.versions li:is([data-state="queued"], [data-state="paused"]) .state { color: var(--lm-wait); }
.versions li[data-state="failed"] .state { color: var(--lm-fail); }

/* Checkbox: Mantine's (20px, default radius, 1px border, primary fill). */
.versions input {
  appearance: none; -webkit-appearance: none; margin: 0; flex: none;
  width: calc(1.25rem * var(--mantine-scale, 1)); height: calc(1.25rem * var(--mantine-scale, 1));
  border-radius: var(--lm-radius); cursor: pointer;
  border: 1px solid var(--lm-control); background: var(--lm-bg);
  display: grid; place-content: center;
  transition: border-color .1s, background-color .1s;
}
.versions input::after {
  content: ''; width: 12px; height: 9px; background: var(--mantine-color-white, #fff);
  -webkit-mask: ${ICON_MANTINE_CHECK} center / contain no-repeat; mask: ${ICON_MANTINE_CHECK} center / contain no-repeat;
  opacity: 0; transform: translateY(4px) scale(.5); transition: opacity .1s, transform .1s;
}
.versions input:checked { background: var(--lm-accent); border-color: var(--lm-accent); }
.versions input:checked::after { opacity: 1; transform: none; }

/* Footer: the primary action and messages (card padding). */
.foot { padding: var(--lm-pad); display: grid; gap: 8px; }
.versions:not([hidden]) + .foot { border-top: 1px solid var(--lm-border); }
/* Civitai's Download button: Mantine light button, 36px, 4px radius, a
   0.3-alpha blue border, no hover change, 1px press offset. */
button.primary {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; height: calc(2.25rem * var(--mantine-scale, 1)); padding: 0 18px;
  font: inherit; font-size: var(--mantine-font-size-sm, 14px); font-weight: 600; line-height: 1;
  cursor: pointer; color: var(--mantine-color-blue-light-color, #74c0fc);
  background: rgba(34,139,230,.15); border: 1px solid rgba(34,139,230,.3);
  border-radius: var(--lm-radius);
}
button.primary:not(:disabled):active { transform: translateY(1px); }
/* Download icon: Civitai's own (tabler "download", 20px). */
button.primary::before {
  content: ''; flex: none; width: 20px; height: 20px; background: currentColor;
  -webkit-mask: ${ICON_DOWNLOAD} center / contain no-repeat; mask: ${ICON_DOWNLOAD} center / contain no-repeat;
}
/* Disabled: a muted version of the same light button, so it keeps its shape
   (same size and radius, 1px blue border at lower alpha, faint blue fill) with
   dimmed but readable text and icon. Mantine's own disabled colours equal the
   card surface in dark mode and left only floating text. */
button.primary:disabled {
  cursor: not-allowed;
  color: var(--lm-dimmed);
  background: rgba(34,139,230,.07); border-color: rgba(34,139,230,.2);
}
:is(button, input):focus-visible {
  outline: 2px solid var(--mantine-primary-color-filled, #1971c2); outline-offset: 2px;
}

.msg { font-size: var(--mantine-font-size-xs, 12px); line-height: var(--mantine-line-height-xs, 1.4); color: var(--lm-dimmed); }
.msg.err { color: var(--lm-error); }

/* Inline in Civitai's sidebar: sit in the column like its own cards. */
:host([data-mode="inline"]) .panel { position: static; width: 100%; z-index: auto; box-shadow: none; }
`;
