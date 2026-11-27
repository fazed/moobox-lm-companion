/**
 * Pre-submission checks (`bun run check:release`): the pure part that compares
 * package.json, CHANGELOG.md, the built manifests and the zip file names.
 */
import { describe, expect, it } from 'vitest';
import { expectedZipNames, newestChangelogVersion, releaseProblems, type ReleaseInput } from '../scripts/release-checks';
import { readSource } from './helpers/read-source';

const NAME = 'lora-manager-browser-extension';
const CHANGELOG = '# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - 2026-12-01\n\n### Added\n\n- x\n\n## [1.2.2] - 2026-11-01\n';

function firefoxManifest(over: Record<string, unknown> = {}, gecko: Record<string, unknown> = {}) {
  return {
    manifest_version: 3,
    version: '1.2.3',
    browser_specific_settings: {
      gecko: {
        id: 'lm-civitai-private@local',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
        ...gecko,
      },
    },
    ...over,
  };
}

function good(over: Partial<ReleaseInput> = {}): ReleaseInput {
  return {
    name: NAME,
    packageVersion: '1.2.3',
    changelog: CHANGELOG,
    firefoxManifest: firefoxManifest(),
    chromeManifest: { manifest_version: 3, version: '1.2.3' },
    outputFiles: expectedZipNames(NAME, '1.2.3'),
    ...over,
  };
}

describe('newestChangelogVersion', () => {
  it('skips [Unreleased] and returns the first released entry', () => {
    expect(newestChangelogVersion(CHANGELOG)).toBe('1.2.3');
  });

  it('handles CRLF text and returns undefined without entries', () => {
    expect(newestChangelogVersion(CHANGELOG.replace(/\n/g, '\r\n'))).toBe('1.2.3');
    expect(newestChangelogVersion('# Changelog\n\n## [Unreleased]\n')).toBeUndefined();
  });

  it('agrees with the real CHANGELOG.md and package.json', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { version: string };
    expect(newestChangelogVersion(await readSource('CHANGELOG.md'))).toBe(pkg.version);
  });
});

describe('expectedZipNames', () => {
  it('names the Chrome, Firefox and sources zips with the version (WXT defaults)', () => {
    expect(expectedZipNames(NAME, '1.2.3')).toEqual([
      'lora-manager-browser-extension-1.2.3-chrome.zip',
      'lora-manager-browser-extension-1.2.3-firefox.zip',
      'lora-manager-browser-extension-1.2.3-sources.zip',
    ]);
  });
});

describe('releaseProblems', () => {
  it('returns no problems for a consistent release', () => {
    expect(releaseProblems(good())).toEqual([]);
  });

  it('reports a package.json version that is not the newest changelog entry', () => {
    const problems = releaseProblems(good({ packageVersion: '1.2.4' }));
    expect(problems.some((p) => p.includes('CHANGELOG.md'))).toBe(true);
  });

  it('reports missing build output', () => {
    const problems = releaseProblems(good({ firefoxManifest: undefined, chromeManifest: undefined }));
    expect(problems.some((p) => p.includes('firefox-mv3'))).toBe(true);
    expect(problems.some((p) => p.includes('chrome-mv3'))).toBe(true);
  });

  it('reports a stale manifest version', () => {
    const problems = releaseProblems(good({ firefoxManifest: firefoxManifest({ version: '1.2.2' }) }));
    expect(problems.some((p) => p.includes('1.2.2'))).toBe(true);
  });

  it('reports a changed add-on id', () => {
    const problems = releaseProblems(good({ firefoxManifest: firefoxManifest({}, { id: 'other@local' }) }));
    expect(problems.some((p) => p.includes('id'))).toBe(true);
  });

  it('reports missing or empty data_collection_permissions', () => {
    for (const dcp of [undefined, {}, { required: [] }]) {
      const problems = releaseProblems(good({ firefoxManifest: firefoxManifest({}, { data_collection_permissions: dcp }) }));
      expect(problems.some((p) => p.includes('data_collection_permissions'))).toBe(true);
    }
  });

  it('reports a strict_min_version below 140', () => {
    for (const v of [undefined, '128.0', '139.0a1']) {
      const problems = releaseProblems(good({ firefoxManifest: firefoxManifest({}, { strict_min_version: v }) }));
      expect(problems.some((p) => p.includes('strict_min_version')), String(v)).toBe(true);
    }
    expect(releaseProblems(good({ firefoxManifest: firefoxManifest({}, { strict_min_version: '141.0' }) }))).toEqual([]);
  });

  it('reports browser_specific_settings in the Chrome manifest', () => {
    const chromeManifest = { version: '1.2.3', browser_specific_settings: {} };
    expect(releaseProblems(good({ chromeManifest })).some((p) => p.includes('Chrome'))).toBe(true);
  });

  it('reports each missing zip by file name', () => {
    const outputFiles = ['lora-manager-browser-extension-1.2.2-firefox.zip', 'chrome-mv3', 'firefox-mv3'];
    const problems = releaseProblems(good({ outputFiles }));
    for (const zip of expectedZipNames(NAME, '1.2.3')) expect(problems.some((p) => p.includes(zip)), zip).toBe(true);
  });
});

describe('package.json scripts', () => {
  it('has a check:release script that runs the checks with Bun', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['check:release']).toBe('bun scripts/check-release.ts');
  });
});
