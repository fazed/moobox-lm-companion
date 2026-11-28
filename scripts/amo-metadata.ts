/**
 * `bun scripts/amo-metadata.ts <release-notes.md> <reviewer-notes.txt> <out.json>`:
 * write the `--amo-metadata` JSON for `web-ext sign`.
 *
 * web-ext merges this object into the AMO API v5 submission
 * (`PUT /api/v5/addons/addon/{guid}/`); the `version` object carries the notes:
 * `approval_notes` (string, visible to Mozilla reviewers only) and
 * `release_notes` (translated field, keyed by locale).
 * https://mozilla.github.io/addons-server/topics/api/addons.html
 */

export type AmoMetadata = {
  version: { approval_notes: string; release_notes: { 'en-US': string } };
};

/** Build the metadata object; throws when either text is empty. */
export function amoMetadata(notes: { approvalNotes: string; releaseNotes: string }): AmoMetadata {
  const approval = notes.approvalNotes.replace(/\r\n/g, '\n').trim();
  const release = notes.releaseNotes.replace(/\r\n/g, '\n').trim();
  if (!approval) throw new Error('the approval notes (reviewer notes) are empty');
  if (!release) throw new Error('the release notes are empty');
  return { version: { approval_notes: approval, release_notes: { 'en-US': release } } };
}

if ((import.meta as { main?: boolean }).main) {
  type Fs = { readFileSync(p: string, enc: 'utf8'): string; writeFileSync(p: string, data: string): void };
  const fsName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
  type Proc = { argv: string[]; exit(c: number): never };
  const proc: Proc = (globalThis as unknown as { process: Proc }).process;

  const [releaseFile, reviewerFile, out] = proc.argv.slice(2);
  if (!releaseFile || !reviewerFile || !out) {
    console.error('usage: bun scripts/amo-metadata.ts <release-notes.md> <reviewer-notes.txt> <out.json>');
    proc.exit(1);
  }
  try {
    const metadata = amoMetadata({
      releaseNotes: fs.readFileSync(releaseFile, 'utf8'),
      approvalNotes: fs.readFileSync(reviewerFile, 'utf8'),
    });
    fs.writeFileSync(out, `${JSON.stringify(metadata, null, 2)}\n`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    proc.exit(1);
  }
}
