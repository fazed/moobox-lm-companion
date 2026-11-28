/**
 * Release workflow helpers (.github/workflows/release.yml):
 * scripts/verify-tag.ts, scripts/release-notes.ts and scripts/amo-metadata.ts.
 * Only the pure functions are tested here; the CLI wrappers are thin.
 */
import { describe, expect, it } from 'vitest';
import { amoMetadata } from '../scripts/amo-metadata';
import { releaseNotes } from '../scripts/release-notes';
import { tagProblems, versionFromTag } from '../scripts/verify-tag';
import { readSource } from './helpers/read-source';

const CHANGELOG = [
  '# Changelog',
  '',
  'Intro text.',
  '',
  '## [Unreleased]',
  '',
  '### Internal',
  '',
  '- Not released yet.',
  '',
  '## [1.2.3] - 2026-12-01',
  '',
  '### Added',
  '',
  '- Newest feature.',
  '',
  '### Fixed',
  '',
  '- A fix.',
  '',
  '## [1.2.2] - 2026-11-01',
  '',
  '### Changed',
  '',
  '- Older change.',
  '',
  '## [1.2.1] - 2026-10-01',
  '',
  '## [1.0.0] - 2026-09-01',
  '',
  '### Added',
  '',
  '- First release.',
  '',
  '[Unreleased]: https://github.com/o/r/compare/v1.2.3...HEAD',
  '[1.2.3]: https://github.com/o/r/compare/v1.2.2...v1.2.3',
  '[1.0.0]: https://github.com/o/r/releases/tag/v1.0.0',
  '',
].join('\n');

describe('versionFromTag', () => {
  it('accepts vX.Y.Z and returns X.Y.Z', () => {
    expect(versionFromTag('v1.2.3')).toBe('1.2.3');
    expect(versionFromTag('v0.10.0')).toBe('0.10.0');
  });

  it('rejects malformed tags', () => {
    for (const tag of ['1.2.3', 'v1.2', 'v1.2.3.4', 'v1.2.3-beta.1', 'v01.2.3', 'V1.2.3', 'v1.2.3 ', 'refs/tags/v1.2.3', '']) {
      expect(versionFromTag(tag), JSON.stringify(tag)).toBeUndefined();
    }
  });
});

describe('tagProblems', () => {
  it('is empty when the tag, package.json and the newest changelog entry agree', () => {
    expect(tagProblems('v1.2.3', '1.2.3', CHANGELOG)).toEqual([]);
  });

  it('reports a tag that does not match package.json', () => {
    const problems = tagProblems('v1.2.4', '1.2.3', CHANGELOG);
    expect(problems.join('\n')).toMatch(/v1\.2\.4.*package\.json.*1\.2\.3/);
  });

  it('reports a malformed tag', () => {
    expect(tagProblems('release-1', '1.2.3', CHANGELOG).join('\n')).toMatch(/not a release tag/);
    expect(tagProblems('', '1.2.3', CHANGELOG).join('\n')).toMatch(/not a release tag/);
  });

  it('reports a changelog whose newest entry is another version (ignoring [Unreleased])', () => {
    const problems = tagProblems('v1.2.4', '1.2.4', CHANGELOG);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/CHANGELOG\.md.*1\.2\.3/);
  });

  it('handles CRLF changelogs', () => {
    expect(tagProblems('v1.2.3', '1.2.3', CHANGELOG.replace(/\n/g, '\r\n'))).toEqual([]);
  });

  it('accepts the current package.json version tag against the real CHANGELOG.md', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { version: string };
    expect(tagProblems(`v${pkg.version}`, pkg.version, await readSource('CHANGELOG.md'))).toEqual([]);
  });
});

describe('releaseNotes', () => {
  it('extracts the newest version without its heading', () => {
    expect(releaseNotes(CHANGELOG, '1.2.3')).toBe('### Added\n\n- Newest feature.\n\n### Fixed\n\n- A fix.\n');
  });

  it('extracts an older version', () => {
    expect(releaseNotes(CHANGELOG, '1.2.2')).toBe('### Changed\n\n- Older change.\n');
  });

  it('does not leak the compare-link footer into the oldest version', () => {
    const notes = releaseNotes(CHANGELOG, '1.0.0');
    expect(notes).toBe('### Added\n\n- First release.\n');
    expect(notes).not.toContain('https://');
  });

  it('never returns the [Unreleased] section', () => {
    expect(() => releaseNotes(CHANGELOG, 'Unreleased')).toThrow();
    expect(releaseNotes(CHANGELOG, '1.2.3')).not.toContain('Not released yet');
  });

  it('fails for a missing version', () => {
    expect(() => releaseNotes(CHANGELOG, '9.9.9')).toThrow(/9\.9\.9.*not found/);
  });

  it('fails for an empty section', () => {
    expect(() => releaseNotes(CHANGELOG, '1.2.1')).toThrow(/1\.2\.1.*empty/);
  });

  it('treats the version literally (dots are not wildcards)', () => {
    expect(() => releaseNotes(CHANGELOG.replace('[1.2.2]', '[1x2x2]'), '1.2.2')).toThrow(/not found/);
  });

  it('handles CRLF changelogs and returns LF text', () => {
    expect(releaseNotes(CHANGELOG.replace(/\n/g, '\r\n'), '1.2.2')).toBe('### Changed\n\n- Older change.\n');
  });

  it('has non-empty notes for the current version in the real CHANGELOG.md', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { version: string };
    const notes = releaseNotes(await readSource('CHANGELOG.md'), pkg.version);
    expect(notes.trim().length).toBeGreaterThan(0);
    expect(notes).not.toMatch(/^## \[/m);
  });
});

describe('amoMetadata', () => {
  it('puts the reviewer notes and the release notes (en-US) on the version', () => {
    expect(amoMetadata({ approvalNotes: 'notes\n', releaseNotes: '- x\n' })).toEqual({
      version: { approval_notes: 'notes', release_notes: { 'en-US': '- x' } },
    });
  });

  it('normalises CRLF', () => {
    const m = amoMetadata({ approvalNotes: 'a\r\nb\r\n', releaseNotes: 'c\r\n' });
    expect(m.version.approval_notes).toBe('a\nb');
    expect(m.version.release_notes['en-US']).toBe('c');
  });

  it('refuses empty notes', () => {
    expect(() => amoMetadata({ approvalNotes: ' \n', releaseNotes: 'x' })).toThrow(/approval notes/);
    expect(() => amoMetadata({ approvalNotes: 'x', releaseNotes: '\n' })).toThrow(/release notes/);
  });
});

describe('store/amo-reviewer-notes.txt', () => {
  it('is version-agnostic and covers the facts reviewers need', async () => {
    const text = await readSource('store/amo-reviewer-notes.txt');
    const pkg = JSON.parse(await readSource('package.json')) as { version: string };
    // No add-on version in the notes (the same file goes with every version).
    expect(text).not.toContain(pkg.version);
    expect(text).not.toMatch(/moobox-lm-\d/);
    for (const needle of [
      'LoRA Manager',
      'civitai.com',
      'civitai.red',
      'civitai.green',
      'http://127.0.0.1:8188',
      'data_collection_permissions',
      'storage',
      'alarms',
      'activeTab',
      'Bun 1.4.4',
      'bun install --frozen-lockfile',
      'bun run zip:firefox',
      '.output/firefox-mv3/',
      'Build instructions for Mozilla reviewers',
      'Not connected',
    ]) {
      expect(text, needle).toContain(needle);
    }
  });
});
