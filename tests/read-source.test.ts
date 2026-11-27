import { describe, expect, it } from 'vitest';
import { extractFunction, readSource } from './helpers/read-source';

// Windows checkouts with core.autocrlf=true have CRLF working files; static
// source tests must behave the same as on an LF checkout.

const toLf = (s: string) => s.replace(/\r\n/g, '\n');
const toCrlf = (s: string) => toLf(s).replace(/\n/g, '\r\n');

describe('static source helpers are line-ending agnostic', () => {
  it('extractFunction finds the same function in CRLF and LF text', () => {
    const lf = 'const a = 1;\nfunction foo(x: number) {\n  return x;\n}\n\nfunction bar() {}\n';
    const expected = 'function foo(x: number) {\n  return x;\n}\n';
    expect(extractFunction(lf, 'foo')).toBe(expected);
    expect(extractFunction(toCrlf(lf), 'foo')).toBe(expected);
  });

  it("extractFunction finds the popup's lmLink regardless of line endings", async () => {
    const main = toLf(await readSource('src/entrypoints/popup/main.ts'));
    const fromLf = extractFunction(main, 'lmLink');
    expect(fromLf).not.toBe('');
    expect(extractFunction(toCrlf(main), 'lmLink')).toBe(fromLf);
  });

  it('readSource returns LF text even when the file on disk is CRLF', async () => {
    // No @types/node in this project: load node modules untyped (tests run in Node).
    const fsName = 'node:fs';
    const osName = 'node:os';
    const pathName = 'node:path';
    const urlName = 'node:url';
    const { mkdtempSync, writeFileSync, rmSync } = (await import(/* @vite-ignore */ fsName)) as {
      mkdtempSync(p: string): string;
      writeFileSync(p: string, d: string): void;
      rmSync(p: string, o: { recursive: true; force: true }): void;
    };
    const { tmpdir } = (await import(/* @vite-ignore */ osName)) as { tmpdir(): string };
    const { join } = (await import(/* @vite-ignore */ pathName)) as { join(...p: string[]): string };
    const { pathToFileURL } = (await import(/* @vite-ignore */ urlName)) as { pathToFileURL(p: string): URL };
    const dir = mkdtempSync(join(tmpdir(), 'read-source-'));
    try {
      const file = join(dir, 'crlf.ts');
      writeFileSync(file, 'line one\r\nline two\r\n');
      expect(await readSource(pathToFileURL(file))).toBe('line one\nline two\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
