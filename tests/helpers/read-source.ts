/**
 * Shared helpers for static source tests (tests that read files under src/ or
 * the repo root and assert on their text).
 *
 * On Windows with git `core.autocrlf=true` the working files are CRLF, so every
 * source read here is normalised to LF; tests can then match on `\n` safely.
 */

// No @types/node in this project: load node:fs untyped (tests run in Node).
type Fs = {
  readFileSync(p: URL, enc: 'utf8'): string;
  readdirSync(p: URL, o: { recursive: true }): string[];
};
async function fs(): Promise<Fs> {
  const name = 'node:fs';
  return (await import(/* @vite-ignore */ name)) as Fs;
}

/** Repository root. */
export const ROOT = new URL('../../', import.meta.url);
/** The extension's source directory. */
export const SRC = new URL('src/', ROOT);

/** Convert CRLF line endings to LF. */
export function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/** Read a text file as LF text; `path` is relative to the repo root or an absolute file URL. */
export async function readSource(path: string | URL): Promise<string> {
  const { readFileSync } = await fs();
  return normalizeEol(readFileSync(typeof path === 'string' ? new URL(path, ROOT) : path, 'utf8'));
}

/** All files under src/ (recursive), as forward-slash paths relative to src/. */
export async function listSources(): Promise<string[]> {
  const { readdirSync } = await fs();
  return readdirSync(SRC, { recursive: true }).map((f) => f.replace(/\\/g, '/'));
}

/** The text of a top-level `function name(...) { ... }` up to its closing `}` line, or ''. */
export function extractFunction(source: string, name: string): string {
  return normalizeEol(source).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))?.[0] ?? '';
}
