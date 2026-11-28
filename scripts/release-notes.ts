/**
 * `bun scripts/release-notes.ts <X.Y.Z> [out-file]`: print (or write) the
 * CHANGELOG.md section of one version, without its `## [X.Y.Z]` heading.
 *
 * Used by .github/workflows/release.yml for the GitHub Release text and the
 * AMO release notes. Fails when the version is missing or its section is empty.
 */

/** The body of the `## [version]` section (LF, trailing newline); throws when missing or empty. */
export function releaseNotes(changelog: string, version: string): string {
  if (version === 'Unreleased') throw new Error('[Unreleased] has no release notes');
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l === `## [${version}]` || l.startsWith(`## [${version}] `));
  if (start < 0) throw new Error(`CHANGELOG.md: version ${version} not found (expected a "## [${version}] - YYYY-MM-DD" heading)`);
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    // The next section, or the compare-link reference block at the bottom.
    if (line.startsWith('## [') || /^\[[^\]]+\]: \S+/.test(line)) break;
    body.push(line);
  }
  const text = body.join('\n').trim();
  if (text === '') throw new Error(`CHANGELOG.md: the section for ${version} is empty`);
  return `${text}\n`;
}

if ((import.meta as { main?: boolean }).main) {
  type Fs = { readFileSync(p: URL, enc: 'utf8'): string; writeFileSync(p: string, data: string): void };
  const fsName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
  type Proc = { argv: string[]; exit(c: number): never };
  const proc: Proc = (globalThis as unknown as { process: Proc }).process;

  const [version, out] = proc.argv.slice(2);
  if (!version) {
    console.error('usage: bun scripts/release-notes.ts <X.Y.Z> [out-file]');
    proc.exit(1);
  }
  try {
    const notes = releaseNotes(fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version);
    if (out) fs.writeFileSync(out, notes);
    else console.log(notes);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    proc.exit(1);
  }
}
