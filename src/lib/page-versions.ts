/**
 * Version list of a Civitai model page, read from the page itself so the
 * panel can fill its dropdown without waiting for the backend.
 *
 * Civitai (Next.js pages router) server-renders the model with tRPC and ships
 * the React Query cache in `__NEXT_DATA__` at props.pageProps.trpcState. That
 * state is either a JSON object `{ json: { queries } }` (superjson) or, in
 * the current site, a string holding a flattened array in which every object
 * value / array item is the index of another array slot (slot 0 is the root).
 * The `["model","getById"]` query holds the model with `modelVersions`.
 *
 * `__NEXT_DATA__` is not updated on client-side navigation, so the model id is
 * always checked. Everything here is best effort: any surprise yields null and
 * the backend list is used instead.
 */

export interface PageVersion {
  id: number;
  name: string;
}

export interface PageModelInfo {
  modelId: number;
  modelName: string;
  modelType: string | null;
  /** In page order (newest first), published versions only. */
  versions: PageVersion[];
}

const MAX_NODES = 500_000;

/** Rebuild a flattened (index-referencing) JSON array; null when malformed. */
export function unflatten(flat: unknown): unknown {
  if (!Array.isArray(flat) || !flat.length) return null;
  const memo = new Map<number, unknown>();
  let visits = 0;
  const hydrate = (i: unknown): unknown => {
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= flat.length) return undefined;
    if (memo.has(i)) return memo.get(i);
    if (++visits > MAX_NODES) throw new Error('too large');
    const v = flat[i];
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      memo.set(i, out);
      for (const x of v) out.push(hydrate(x));
      return out;
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      memo.set(i, out);
      for (const [k, x] of Object.entries(v)) out[k] = hydrate(x);
      return out;
    }
    memo.set(i, v);
    return v;
  };
  try {
    return hydrate(0);
  } catch {
    return null;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function queriesOf(trpcState: unknown): unknown[] {
  let state = trpcState;
  if (typeof state === 'string') {
    try {
      state = JSON.parse(state);
    } catch {
      return [];
    }
  }
  if (Array.isArray(state)) state = unflatten(state);
  if (!isObj(state)) return [];
  const queries = isObj(state.json) ? state.json.queries : state.queries;
  return Array.isArray(queries) ? queries : [];
}

function isGetById(queryKey: unknown): boolean {
  return Array.isArray(queryKey) && Array.isArray(queryKey[0]) && queryKey[0][0] === 'model' && queryKey[0][1] === 'getById';
}

/** Model info from the `__NEXT_DATA__` JSON text, or null. */
export function modelInfoFromNextData(text: string | null | undefined, modelId: number): PageModelInfo | null {
  if (!text) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const pageProps = isObj(data) && isObj(data.props) && isObj(data.props.pageProps) ? data.props.pageProps : null;
  if (!pageProps) return null;
  for (const q of queriesOf(pageProps.trpcState)) {
    if (!isObj(q) || !isGetById(q.queryKey) || !isObj(q.state)) continue;
    const model = q.state.data;
    if (!isObj(model) || model.id !== modelId || !Array.isArray(model.modelVersions)) continue;
    const versions: PageVersion[] = [];
    for (const v of model.modelVersions) {
      if (!isObj(v) || typeof v.id !== 'number' || !Number.isSafeInteger(v.id) || v.id <= 0) continue;
      if (typeof v.status === 'string' && v.status !== 'Published') continue;
      versions.push({ id: v.id, name: typeof v.name === 'string' ? v.name : '' });
    }
    if (!versions.length) return null;
    return {
      modelId,
      modelName: typeof model.name === 'string' ? model.name : '',
      modelType: typeof model.type === 'string' ? model.type : null,
      versions,
    };
  }
  return null;
}

/** The fields of a backend version entry used by the panel. */
export interface PanelVersion extends PageVersion {
  thumbnailUrl: string | null;
  inLibrary: boolean;
  hasBeenDownloaded: boolean;
}

/**
 * Versions for the panel's version list: the backend list when it has one (it
 * carries library flags and thumbnails), else the page's list with flags
 * from the local library lookup, else none.
 */
export function panelVersions(
  status: { versions: PanelVersion[]; libraryVersionIds: number[]; downloadedVersionIds?: number[] } | null,
  page: PageModelInfo | null,
): PanelVersion[] {
  if (status?.versions.length) return status.versions;
  if (!page) return [];
  return page.versions.map((v) => ({
    id: v.id,
    name: v.name,
    thumbnailUrl: null,
    inLibrary: !!status?.libraryVersionIds.includes(v.id),
    hasBeenDownloaded: !!status?.downloadedVersionIds?.includes(v.id),
  }));
}

/** Same, reading the script element from `doc`. */
export function modelInfoFromPage(doc: Document, modelId: number): PageModelInfo | null {
  try {
    return modelInfoFromNextData(doc.getElementById('__NEXT_DATA__')?.textContent, modelId);
  } catch {
    return null;
  }
}
