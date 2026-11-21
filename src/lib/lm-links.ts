/**
 * Links into LoRA Manager's own web UI (pure, unit tested).
 *
 * Two UIs can exist on a backend:
 * - classic: server-rendered pages at /loras, /checkpoints, /embeddings
 *   (every LoRA Manager version). No deep links for settings, organize or a
 *   single model, so those open the LoRAs page and a hint says where to click.
 * - modern (fork): a single-page app at /lm-ui/ with routes /lm-ui/loras,
 *   /lm-ui/settings, /lm-ui/downloads, /lm-ui/search?q=… and
 *   /lm-ui/<library>?open=<file_path> (opens a model's detail drawer).
 *
 * The interface preference is 'auto' by default: modern when the backend
 * serves /lm-ui/ (probed by the background), else classic.
 */

/** Stored preference. */
export type LmInterfacePref = 'auto' | 'modern' | 'classic';
/** Interface the links actually use. */
export type LmInterface = 'modern' | 'classic';
/** Result of probing `<backend>/lm-ui/` (see LmApi.probeModernUi). */
export type ModernUiAvailability = 'available' | 'missing' | 'unknown';
/** Library page of a model type. */
export type LibraryPrefix = 'loras' | 'checkpoints' | 'embeddings';

export const LM_INTERFACE_PREFS: readonly LmInterfacePref[] = ['auto', 'modern', 'classic'];

/** Library page of a check-models-exist `modelType`; null for types without one (other, workflow). */
export function libraryPrefix(modelType: string | null | undefined): LibraryPrefix | null {
  switch ((modelType ?? '').toLowerCase()) {
    case 'lora':
    case 'locon':
    case 'dora':
      return 'loras';
    case 'checkpoint':
      return 'checkpoints';
    case 'embedding':
    case 'textualinversion':
      return 'embeddings';
    default:
      return null;
  }
}

export function sanitizeInterfacePref(value: unknown): LmInterfacePref {
  return typeof value === 'string' && (LM_INTERFACE_PREFS as readonly string[]).includes(value)
    ? (value as LmInterfacePref)
    : 'auto';
}

/**
 * Interface to link to. A backend known to lack /lm-ui/ always gets the
 * classic UI (also when 'modern' was chosen), so links never break. With
 * 'auto', an unknown probe result (backend not answering) also means
 * classic: those pages exist on every LoRA Manager.
 */
export function resolveInterface(pref: LmInterfacePref, availability: ModernUiAvailability): LmInterface {
  if (pref === 'classic' || availability === 'missing') return 'classic';
  if (pref === 'modern') return 'modern';
  return availability === 'available' ? 'modern' : 'classic';
}

/** One line for the options page: what was detected and what the links open. */
export function interfaceStatusText(pref: LmInterfacePref, availability: ModernUiAvailability, ui: LmInterface): string {
  const detected =
    availability === 'available'
      ? 'This LoRA Manager serves the modern interface (/lm-ui/).'
      : availability === 'missing'
        ? 'This LoRA Manager has no modern interface (/lm-ui/ not found or not built).'
        : 'Could not reach LoRA Manager to check for the modern interface.';
  const opens = ui === 'modern' ? 'Links open the modern interface.' : 'Links open the classic pages.';
  const fallback = pref === 'modern' && ui === 'classic' ? ' (Modern is selected, so they switch to it once /lm-ui/ is available.)' : '';
  return `${detected} ${opens}${fallback}`;
}

const MODERN_MOUNT = '/lm-ui';

function at(backendUrl: string, path: string): string {
  return new URL(path, backendUrl).toString();
}

/** Query string with %20 for spaces (not '+'), so every router decodes it the same way. */
function query(params: Record<string, string>): string {
  const parts = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Classic LoRAs page on the configured backend. */
export function lmPageUrl(backendUrl: string): string {
  return at(backendUrl, '/loras');
}

export interface LmLinks {
  /** The LoRA library. */
  library: string;
  /** LoRA Manager's own settings. */
  settings: string;
  /** Download queue and history. */
  downloads: string;
  /** Where auto organize starts (no dedicated route in either UI). */
  organize: string;
}

export function lmLinks(backendUrl: string, ui: LmInterface): LmLinks {
  if (ui === 'modern') {
    const library = at(backendUrl, `${MODERN_MOUNT}/loras`);
    return {
      library,
      settings: at(backendUrl, `${MODERN_MOUNT}/settings`),
      downloads: at(backendUrl, `${MODERN_MOUNT}/downloads`),
      organize: library,
    };
  }
  const page = lmPageUrl(backendUrl);
  return { library: page, settings: page, downloads: page, organize: page };
}

/** Where to click once the settings link has opened. */
export function settingsHint(ui: LmInterface): string {
  return ui === 'modern'
    ? 'opens the Settings page of LoRA Manager. Parallel queue downloads and the folder and file name templates are on the Downloads tab, default download folders on the Library & folders tab.'
    : 'click the gear icon at the top right of LoRA Manager. Parallel queue downloads are under General > Downloads, default download folders under Library > Default Roots, folder and filename templates and auto organize options under Organization.';
}

/** Where to click once the organize link has opened. */
export function organizeHint(ui: LmInterface): string {
  return ui === 'modern'
    ? 'on the LoRAs (or Checkpoints/Embeddings) page, open the Tools menu in the toolbar and choose "Organize…" (on a phone it is in the Filters sheet).'
    : 'on the LoRAs (or Checkpoints/Embeddings) page, click Bulk in the toolbar, select models (Ctrl+A selects the visible models), then right-click and choose "Auto-Organize Selected".';
}

/** Kept for callers that only know the classic UI. */
export const LM_SETTINGS_HINT = settingsHint('classic');
export const LM_AUTO_ORGANIZE_HINT = organizeHint('classic');

/** What the extension knows about a model in the library. */
export interface ModelTarget {
  /** Library page of the model's type; null for types without one (other, workflow). */
  prefix: LibraryPrefix | null;
  /** Local file path from the backend (list endpoint); null when not known. */
  filePath: string | null;
  /** Model name, for a search when the file path is unknown. */
  modelName: string;
}

export interface ModelLink {
  url: string;
  /** 'open': the model's detail drawer; 'search': a search for its name; 'library': its library page. */
  kind: 'open' | 'search' | 'library';
}

/**
 * Link that shows one model in LoRA Manager. Modern UI: its detail drawer
 * when the file path is known, else a search for its name. Classic UI: the
 * library page of its type (the classic UI has no model deep link).
 */
export function modelLink(backendUrl: string, ui: LmInterface, target: ModelTarget): ModelLink {
  const name = target.modelName.trim();
  if (ui === 'classic') return { url: at(backendUrl, `/${target.prefix ?? 'loras'}`), kind: 'library' };
  if (target.prefix && target.filePath) {
    // The modern UI keys models by their forward-slash path.
    const open = target.filePath.replace(/\\/g, '/');
    return { url: at(backendUrl, `${MODERN_MOUNT}/${target.prefix}${query({ open })}`), kind: 'open' };
  }
  if (name) {
    const path = target.prefix ? `${MODERN_MOUNT}/${target.prefix}${query({ q: name })}` : `${MODERN_MOUNT}/search${query({ q: name })}`;
    return { url: at(backendUrl, path), kind: 'search' };
  }
  return { url: at(backendUrl, `${MODERN_MOUNT}/${target.prefix ?? 'loras'}`), kind: 'library' };
}

/**
 * Pick the local file to open: the file of `versionId` when present, else
 * the first file. Only items that really belong to `modelId` count (an
 * older backend may ignore the civitai_model_id filter and list everything).
 */
export function pickModelFile(
  items: ReadonlyArray<{ file_path?: unknown; civitai?: { id?: unknown; modelId?: unknown } | null }>,
  modelId: number,
  versionId: number | null,
): string | null {
  const own = items.filter(
    (i) => typeof i.file_path === 'string' && i.file_path && Number(i.civitai?.modelId) === modelId,
  );
  const exact = versionId !== null ? own.find((i) => Number(i.civitai?.id) === versionId) : undefined;
  return ((exact ?? own[0])?.file_path as string | undefined) ?? null;
}
