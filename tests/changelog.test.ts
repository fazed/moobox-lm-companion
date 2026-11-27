/**
 * Version bookkeeping: package.json (the source of the manifest version) and
 * CHANGELOG.md (Keep a Changelog) must agree.
 */
import { describe, expect, it } from 'vitest';
import { readSource } from './helpers/read-source';

// SemVer 2.0.0 (https://semver.org), without a leading "v".
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

type Entry = { version: string; date: string };

async function packageVersion(): Promise<string> {
  return (JSON.parse(await readSource('package.json')) as { version: string }).version;
}

async function changelog(): Promise<string> {
  return readSource('CHANGELOG.md');
}

/** Released entries (`## [x.y.z] - YYYY-MM-DD`), in file order. */
function releasedEntries(text: string): Entry[] {
  return [...text.matchAll(/^## \[([^\]]+)\](?: - (\S+))?\s*$/gm)]
    .filter((m) => m[1] !== 'Unreleased')
    .map((m) => ({ version: m[1] ?? '', date: m[2] ?? '' }));
}

/** Compare two release versions (major.minor.patch; pre-release ranks lower). */
function compareSemver(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) throw new Error(`not SemVer: ${a} / ${b}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  if (pa[4] && !pb[4]) return -1;
  if (!pa[4] && pb[4]) return 1;
  return (pa[4] ?? '').localeCompare(pb[4] ?? '');
}

describe('versioning', () => {
  it('package.json has a valid SemVer version', async () => {
    expect(await packageVersion()).toMatch(SEMVER);
  });

  it('the manifest version is numeric (Chrome: 1-4 dot-separated integers)', async () => {
    const core = (await packageVersion()).split(/[-+]/)[0];
    expect(core).toMatch(/^\d+(\.\d+){0,3}$/);
  });

  it('CHANGELOG.md starts with an [Unreleased] section', async () => {
    const headings = [...(await changelog()).matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
    expect(headings[0]).toBe('Unreleased');
  });

  it('package.json version equals the newest CHANGELOG.md entry', async () => {
    const entries = releasedEntries(await changelog());
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]?.version).toBe(await packageVersion());
  });

  it('every CHANGELOG.md entry is SemVer with an ISO date', async () => {
    for (const { version, date } of releasedEntries(await changelog())) {
      expect(version).toMatch(SEMVER);
      expect(date, `date of ${version}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('CHANGELOG.md entries are in strictly descending order (versions and dates)', async () => {
    const entries = releasedEntries(await changelog());
    for (const [i, newer] of entries.slice(0, -1).entries()) {
      const older = entries[i + 1]!;
      expect(compareSemver(newer.version, older.version), `${newer.version} > ${older.version}`).toBeGreaterThan(0);
      expect(newer.date >= older.date, `${newer.date} >= ${older.date}`).toBe(true);
    }
  });

  it('CHANGELOG.md has a link reference for [Unreleased] and every entry', async () => {
    const text = await changelog();
    const refs = new Set([...text.matchAll(/^\[([^\]]+)\]: https:\/\/\S+$/gm)].map((m) => m[1]));
    expect(refs.has('Unreleased')).toBe(true);
    for (const { version } of releasedEntries(text)) expect(refs.has(version), `link for [${version}]`).toBe(true);
  });
});
