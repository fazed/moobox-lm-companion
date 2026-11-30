/**
 * Links into MooBox LM's own web UI (pure, unit tested).
 *
 * MooBox LM serves a single-page app at /lm-ui/ with routes /lm-ui/loras,
 * /lm-ui/settings, /lm-ui/downloads, /lm-ui/search?q=... and
 * /lm-ui/<library>?open=<file_path> (opens a model's detail drawer). The
 * extension supports only this backend, so links always open /lm-ui/.
 */

/** Library page of a model type. */
export type LibraryPrefix = 'loras' | 'checkpoints' | 'embeddings';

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

const UI_MOUNT = '/lm-ui';

function at(backendUrl: string, path: string): string {
  return new URL(path, backendUrl).toString();
}

/** Query string with %20 for spaces (not '+'), so every router decodes it the same way. */
function query(params: Record<string, string>): string {
  const parts = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export interface LmLinks {
  /** The LoRA library. */
  library: string;
  /** MooBox LM's own settings. */
  settings: string;
  /** Download queue and history. */
  downloads: string;
  /** Where auto organize starts (no dedicated route). */
  organize: string;
}

export function lmLinks(backendUrl: string): LmLinks {
  const library = at(backendUrl, `${UI_MOUNT}/loras`);
  return {
    library,
    settings: at(backendUrl, `${UI_MOUNT}/settings`),
    downloads: at(backendUrl, `${UI_MOUNT}/downloads`),
    organize: library,
  };
}

/** Where to click once the settings link has opened. */
export const LM_SETTINGS_HINT =
  'opens the Settings page of MooBox LM. Parallel queue downloads and the folder and file name templates are on the Downloads tab, default download folders on the Library & folders tab.';

/** Where to click once the organize link has opened. */
export const LM_AUTO_ORGANIZE_HINT =
  'on the LoRAs (or Checkpoints/Embeddings) page, open the Tools menu in the toolbar and choose "Organize…" (on a phone it is in the Filters sheet).';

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
 * Link that shows one model in MooBox LM: its detail drawer when the file
 * path is known, else a search for its name.
 */
export function modelLink(backendUrl: string, target: ModelTarget): ModelLink {
  const name = target.modelName.trim();
  if (target.prefix && target.filePath) {
    // The UI keys models by their forward-slash path.
    const open = target.filePath.replace(/\\/g, '/');
    return { url: at(backendUrl, `${UI_MOUNT}/${target.prefix}${query({ open })}`), kind: 'open' };
  }
  if (name) {
    const path = target.prefix ? `${UI_MOUNT}/${target.prefix}${query({ q: name })}` : `${UI_MOUNT}/search${query({ q: name })}`;
    return { url: at(backendUrl, path), kind: 'search' };
  }
  return { url: at(backendUrl, `${UI_MOUNT}/${target.prefix ?? 'loras'}`), kind: 'library' };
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
