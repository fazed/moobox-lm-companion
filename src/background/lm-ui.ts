/**
 * The "Open in MooBox LM" action of the model panel: resolves the model's
 * link in the MooBox LM web UI and opens it.
 */
import { libraryPrefix, modelLink, pickModelFile, type ModelLink } from '@/lib/lm-links';
import { openBackendLink } from '@/lib/open-link';
import { backend } from './backend';
import { libraryInfo } from './status-cache';

/**
 * Link to a model in MooBox LM. The detail drawer needs the local file path:
 * it comes from the library list endpoint filtered by the Civitai model id
 * (read-only). Without it, the link searches for the name.
 */
export async function modelLinkFor(modelId: number, versionId: number | null, modelName: string): Promise<ModelLink> {
  const api = await backend();
  const lib = await libraryInfo(modelId).catch(() => undefined);
  const prefix = libraryPrefix(lib?.modelType);
  let filePath: string | null = null;
  if (prefix) {
    const res = await api.libraryFilesOfModel(prefix, modelId).catch(() => undefined);
    filePath = pickModelFile(Array.isArray(res?.items) ? res.items : [], modelId, versionId);
  }
  return modelLink(api.baseUrl, { prefix, filePath, modelName });
}

/** Resolve the model link and open it in a new tab (no extra permission needed). */
export async function openModelInLm(modelId: number, versionId: number | null, modelName: string): Promise<ModelLink> {
  const link = await modelLinkFor(modelId, versionId, modelName);
  await openBackendLink(link.url);
  return link;
}
