import { describe, expect, it } from 'vitest';
import { isVideoUrl, stillThumbnailUrl, thumbnailKind } from '@/lib/thumbnail';

const BASE = 'https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/76a16e2e-ccd9-4f2d-9d58-881c0de16cb7';
const STILL = 'anim=false,transcode=true,width=450,optimized=true';

describe('isVideoUrl', () => {
  it('detects video files and Civitai transcodes', () => {
    expect(isVideoUrl(`${BASE}/original=true/149734696.mp4`)).toBe(true);
    expect(isVideoUrl(`${BASE}/original=true/149734696.WEBM`)).toBe(true);
    expect(isVideoUrl(`${BASE}/transcode=true,width=450,optimized=true/149734696.jpeg`)).toBe(true);
    expect(isVideoUrl('https://example.com/clip.mp4?x=1')).toBe(true);
  });

  it('treats images and stills as images', () => {
    expect(isVideoUrl(`${BASE}/original=true/149734707.jpeg`)).toBe(false);
    expect(isVideoUrl(`${BASE}/${STILL}/149734696.jpeg`)).toBe(false);
    expect(isVideoUrl(`${BASE}/anim=false,width=450/149734696.mp4`)).toBe(false);
    expect(isVideoUrl('')).toBe(false);
    expect(isVideoUrl(null)).toBe(false);
    expect(isVideoUrl('not a url')).toBe(false);
  });
});

describe('stillThumbnailUrl', () => {
  it('turns a raw API video URL into a still frame', () => {
    expect(stillThumbnailUrl(`${BASE}/original=true/149734696.mp4`)).toBe(`${BASE}/${STILL}/149734696.jpeg`);
  });

  it('turns a backend-rewritten transcode URL into a still frame', () => {
    expect(stillThumbnailUrl(`${BASE}/transcode=true,width=450,optimized=true/149734696.mp4`)).toBe(
      `${BASE}/${STILL}/149734696.jpeg`,
    );
  });

  it('inserts the options segment when the path has none', () => {
    expect(stillThumbnailUrl(`${BASE}/149734696.webm`)).toBe(`${BASE}/${STILL}/149734696.jpeg`);
  });

  it('honours the width and keeps the query string', () => {
    expect(stillThumbnailUrl(`${BASE}/original=true/1.mp4?token=a`, 96)).toBe(
      `${BASE}/anim=false,transcode=true,width=96,optimized=true/1.jpeg?token=a`,
    );
  });

  it('works for other Civitai CDN hosts', () => {
    expect(stillThumbnailUrl('https://image.civitai.red/k/u/original=true/1.mp4')).toBe(
      `https://image.civitai.red/k/u/${STILL}/1.jpeg`,
    );
  });

  it('leaves images, stills and foreign videos unchanged', () => {
    const img = `${BASE}/original=true/149734707.jpeg`;
    expect(stillThumbnailUrl(img)).toBe(img);
    const still = `${BASE}/${STILL}/149734696.jpeg`;
    expect(stillThumbnailUrl(still)).toBe(still);
    expect(stillThumbnailUrl('https://example.com/a/b/clip.mp4')).toBe('https://example.com/a/b/clip.mp4');
    // The site itself is not the image CDN.
    expect(stillThumbnailUrl('https://civitai.com/a/b/clip.mp4')).toBe('https://civitai.com/a/b/clip.mp4');
  });

  it('returns an empty string for nothing', () => {
    expect(stillThumbnailUrl('')).toBe('');
    expect(stillThumbnailUrl(null)).toBe('');
    expect(stillThumbnailUrl(undefined)).toBe('');
  });
});

describe('thumbnailKind', () => {
  it('classifies URLs for rendering', () => {
    expect(thumbnailKind('')).toBe('none');
    expect(thumbnailKind(null)).toBe('none');
    expect(thumbnailKind(`${BASE}/${STILL}/1.jpeg`)).toBe('image');
    expect(thumbnailKind('https://example.com/clip.mp4')).toBe('video');
  });
});
