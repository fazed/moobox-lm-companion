/**
 * `bun run check:release`: verify a release before uploading it to AMO.
 *
 * Run after `bun run build && bun run build:firefox && bun run zip && bun run zip:firefox`.
 * Checks package.json against CHANGELOG.md, the built manifests (version,
 * Firefox add-on id, data_collection_permissions, strict_min_version) and the
 * zip file names in .output/. Exits with code 1 when something is wrong.
 */
import { ZIP_PREFIX } from '../config/manifest';
import { expectedZipNames, releaseProblems } from './release-checks';

// No @types/node in this project: load node:fs untyped (runs under Bun).
type Fs = {
  readFileSync(p: URL, enc: 'utf8'): string;
  readdirSync(p: URL): string[];
  existsSync(p: URL): boolean;
};
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const proc = (globalThis as unknown as { process: { exit(code: number): never } }).process;

const ROOT = new URL('../', import.meta.url);
const OUTPUT = new URL('.output/', ROOT);

function readJson(path: string): unknown {
  const url = new URL(path, ROOT);
  return fs.existsSync(url) ? (JSON.parse(fs.readFileSync(url, 'utf8')) as unknown) : undefined;
}

const pkg = readJson('package.json') as { version: string };
const problems = releaseProblems({
  name: ZIP_PREFIX,
  packageVersion: pkg.version,
  changelog: fs.readFileSync(new URL('CHANGELOG.md', ROOT), 'utf8'),
  firefoxManifest: readJson('.output/firefox-mv3/manifest.json'),
  chromeManifest: readJson('.output/chrome-mv3/manifest.json'),
  outputFiles: fs.existsSync(OUTPUT) ? fs.readdirSync(OUTPUT) : [],
});

if (problems.length > 0) {
  console.error(`Release ${pkg.version} is not ready:`);
  for (const p of problems) console.error(`  - ${p}`);
  proc.exit(1);
}
console.log(`Release ${pkg.version} is ready for AMO:`);
for (const zip of expectedZipNames(ZIP_PREFIX, pkg.version)) console.log(`  .output/${zip}`);
