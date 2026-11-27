import { browser } from 'wxt/browser';

/** The manifest fields that carry the version (WXT sets `version` from package.json). */
export type VersionManifest = { version?: string; version_name?: string } | null | undefined;

/** The manifest version with a v prefix, e.g. v1.2.3 (prefers `version_name`); empty when it has none. */
export function formatVersion(manifest: VersionManifest): string {
  const raw = (manifest?.version_name?.trim() || manifest?.version?.trim()) ?? '';
  if (!raw) return '';
  return raw.startsWith('v') ? raw : `v${raw}`;
}

/** The running extension's version (v prefix), read from its manifest; empty if unavailable. */
export function extensionVersion(): string {
  try {
    return formatVersion(browser.runtime.getManifest());
  } catch {
    return '';
  }
}
