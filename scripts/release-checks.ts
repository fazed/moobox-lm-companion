/**
 * Pure pre-submission checks used by scripts/check-release.ts (and tests).
 * No file system access here: the caller passes the file contents in.
 */
import { FIREFOX_MIN_VERSION, GECKO_ID } from '../config/manifest';

export type ReleaseInput = {
  /** The zip file name prefix (ZIP_PREFIX in config/manifest.ts). */
  name: string;
  /** package.json `version`. */
  packageVersion: string;
  /** CHANGELOG.md text. */
  changelog: string;
  /** Parsed .output/firefox-mv3/manifest.json, or undefined when not built. */
  firefoxManifest: unknown;
  /** Parsed .output/chrome-mv3/manifest.json, or undefined when not built. */
  chromeManifest: unknown;
  /** File and directory names in .output/. */
  outputFiles: string[];
};

type Gecko = {
  id?: unknown;
  strict_min_version?: unknown;
  data_collection_permissions?: { required?: unknown };
};
type Manifest = { version?: unknown; browser_specific_settings?: { gecko?: Gecko } };

/** The newest released version in CHANGELOG.md (skips `[Unreleased]`). */
export function newestChangelogVersion(changelog: string): string | undefined {
  for (const m of changelog.matchAll(/^## \[([^\]]+)\]/gm)) {
    if (m[1] !== 'Unreleased') return m[1];
  }
  return undefined;
}

/** The zip names `bun run zip` / `zip:firefox` produce for a version (wxt.config.ts templates). */
export function expectedZipNames(name: string, version: string): string[] {
  return ['chrome', 'firefox', 'sources'].map((kind) => `${name}-${version}-${kind}.zip`);
}

/** Major version of a Firefox version string such as `140.0` or `139.0a1`. */
function majorVersion(v: unknown): number {
  return typeof v === 'string' ? Number.parseInt(v, 10) : Number.NaN;
}

/** Everything that is wrong with the release; empty when it is ready. */
export function releaseProblems(input: ReleaseInput): string[] {
  const problems: string[] = [];
  const v = input.packageVersion;

  const newest = newestChangelogVersion(input.changelog);
  if (newest !== v) {
    problems.push(`package.json version ${v} is not the newest CHANGELOG.md entry (${newest ?? 'none'})`);
  }

  const firefox = input.firefoxManifest as Manifest | undefined;
  if (!firefox) {
    problems.push('.output/firefox-mv3/manifest.json is missing: run `bun run build:firefox`');
  } else {
    if (firefox.version !== v) {
      problems.push(`Firefox manifest version ${String(firefox.version)} is not ${v}: rebuild with \`bun run build:firefox\``);
    }
    const gecko = firefox.browser_specific_settings?.gecko;
    if (gecko?.id !== GECKO_ID) {
      problems.push(`Firefox add-on id is ${String(gecko?.id)}, expected ${GECKO_ID}`);
    }
    const required = gecko?.data_collection_permissions?.required;
    if (!Array.isArray(required) || required.length === 0) {
      problems.push('Firefox manifest has no data_collection_permissions.required (AMO rejects new add-ons without it)');
    }
    if (!(majorVersion(gecko?.strict_min_version) >= majorVersion(FIREFOX_MIN_VERSION))) {
      problems.push(
        `Firefox strict_min_version is ${String(gecko?.strict_min_version)}, expected ${FIREFOX_MIN_VERSION} or higher`,
      );
    }
  }

  const chrome = input.chromeManifest as Manifest | undefined;
  if (!chrome) {
    problems.push('.output/chrome-mv3/manifest.json is missing: run `bun run build`');
  } else {
    if (chrome.version !== v) {
      problems.push(`Chrome manifest version ${String(chrome.version)} is not ${v}: rebuild with \`bun run build\``);
    }
    if (chrome.browser_specific_settings !== undefined) {
      problems.push('Chrome manifest has browser_specific_settings (Firefox only)');
    }
  }

  for (const zip of expectedZipNames(input.name, v)) {
    if (!input.outputFiles.includes(zip)) {
      problems.push(`.output/${zip} is missing: run \`bun run zip && bun run zip:firefox\``);
    }
  }
  return problems;
}
