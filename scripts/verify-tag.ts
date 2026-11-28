/**
 * `bun scripts/verify-tag.ts <tag>` (or RELEASE_TAG=<tag>): check that a
 * release tag `vX.Y.Z` matches package.json and the newest CHANGELOG.md entry.
 *
 * Used by .github/workflows/release.yml before anything is built or published.
 * On success it prints only the version (X.Y.Z) to stdout; problems go to
 * stderr and the exit code is 1.
 */
import { newestChangelogVersion } from './release-checks';

/** `vX.Y.Z` (SemVer core, no leading zeros, no pre-release) -> `X.Y.Z`, else undefined. */
export function versionFromTag(tag: string): string | undefined {
  return /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(tag)?.[1];
}

/** Everything that is wrong with releasing `tag`; empty when it is consistent. */
export function tagProblems(tag: string, packageVersion: string, changelog: string): string[] {
  const version = versionFromTag(tag);
  if (!version) return [`"${tag}" is not a release tag: expected vX.Y.Z (for example v1.2.3)`];
  const problems: string[] = [];
  if (version !== packageVersion) {
    problems.push(`tag ${tag} does not match package.json version ${packageVersion} (expected tag v${packageVersion})`);
  }
  const newest = newestChangelogVersion(changelog);
  if (newest !== version) {
    problems.push(`tag ${tag} is not the newest CHANGELOG.md entry (${newest ?? 'none'})`);
  }
  return problems;
}

if ((import.meta as { main?: boolean }).main) {
  type Fs = { readFileSync(p: URL, enc: 'utf8'): string };
  const fsName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
  type Proc = { argv: string[]; env: Record<string, string | undefined>; exit(c: number): never };
  const proc: Proc = (globalThis as unknown as { process: Proc }).process;
  const ROOT = new URL('../', import.meta.url);

  const tag = proc.argv[2] ?? proc.env.RELEASE_TAG ?? '';
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', ROOT), 'utf8')) as { version: string };
  const problems = tagProblems(tag, pkg.version, fs.readFileSync(new URL('CHANGELOG.md', ROOT), 'utf8'));
  if (problems.length > 0) {
    console.error(`Tag check failed for "${tag}":`);
    for (const p of problems) console.error(`  - ${p}`);
    proc.exit(1);
  }
  console.log(pkg.version);
}
