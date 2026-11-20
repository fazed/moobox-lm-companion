import { describe, expect, it } from 'vitest';
import { needsRuntimePermission, normalizeBackendAddress, originPattern } from '@/lib/address';

const ok = (input: string) => {
  const r = normalizeBackendAddress(input);
  if (!r.ok) throw new Error(r.error);
  return r.url;
};

describe('normalizeBackendAddress', () => {
  it('turns a bare port into a loopback URL', () => {
    expect(ok('8000')).toBe('http://127.0.0.1:8000');
    expect(ok(' 8188 ')).toBe('http://127.0.0.1:8188');
  });

  it('adds http:// to host:port and host', () => {
    expect(ok('localhost:8188')).toBe('http://localhost:8188');
    expect(ok('192.168.1.20:8000')).toBe('http://192.168.1.20:8000');
    expect(ok('comfy.lan')).toBe('http://comfy.lan');
  });

  it('keeps https and strips paths, queries and trailing slashes', () => {
    expect(ok('https://comfy.example.com/')).toBe('https://comfy.example.com');
    expect(ok('https://comfy.example.com:8443/loras?x=1')).toBe('https://comfy.example.com:8443');
    expect(ok('HTTP://127.0.0.1:8188/')).toBe('http://127.0.0.1:8188');
  });

  it('drops default ports', () => {
    expect(ok('http://host:80')).toBe('http://host');
    expect(ok('https://host:443')).toBe('https://host');
  });

  it('accepts IPv6 loopback', () => {
    expect(ok('http://[::1]:8188')).toBe('http://[::1]:8188');
  });

  it('rejects garbage', () => {
    expect(normalizeBackendAddress('').ok).toBe(false);
    expect(normalizeBackendAddress('ftp://host').ok).toBe(false);
    expect(normalizeBackendAddress('http://host:99999').ok).toBe(false);
    expect(normalizeBackendAddress('http://').ok).toBe(false);
  });
});

describe('permissions', () => {
  it('needs no runtime permission for http loopback', () => {
    expect(needsRuntimePermission('http://127.0.0.1:8000')).toBe(false);
    expect(needsRuntimePermission('http://localhost:8188')).toBe(false);
  });

  it('needs runtime permission for other hosts or https', () => {
    expect(needsRuntimePermission('http://192.168.1.20:8000')).toBe(true);
    expect(needsRuntimePermission('https://127.0.0.1:8443')).toBe(true);
  });

  it('builds port-less match patterns', () => {
    expect(originPattern('http://192.168.1.20:8000')).toBe('http://192.168.1.20/*');
    expect(originPattern('https://comfy.example.com')).toBe('https://comfy.example.com/*');
  });
});
