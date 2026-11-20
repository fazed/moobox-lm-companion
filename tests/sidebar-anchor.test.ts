import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/settings';
import {
  createHideTarget,
  findCreateButton,
  findDownloadCard,
  findPanelAnchor,
  OWN_HOST_ATTR,
  type ElementLike,
} from '@/lib/sidebar-anchor';

/** Minimal element tree (no DOM implementation needed). */
class El implements ElementLike {
  parentElement: El | null = null;
  children: El[] = [];
  className: string;
  constructor(
    public tagName: string,
    private attrs: Record<string, string> = {},
    private ownText = '',
    ...kids: El[]
  ) {
    this.className = attrs.class ?? '';
    for (const k of kids) this.append(k);
  }
  append(k: El): this {
    k.parentElement = this;
    this.children.push(k);
    return this;
  }
  get textContent(): string {
    return this.ownText + this.children.map((c) => c.textContent).join('');
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
}
const el = (tag: string, attrs: Record<string, string> = {}, text = '', ...kids: El[]) => new El(tag, attrs, text, ...kids);
const CARD = { class: 'm_e615b15f mantine-Card-root m_1b7284a3 mantine-Paper-root' };

/** Shape of the real sidebar (Nov 2026), optionally without tour hooks. */
function page({ tour = true, create = true } = {}) {
  const header = el('HEADER', {}, '', el('BUTTON', {}, 'Create'));
  const iconRow = el(
    'DIV',
    { class: 'flex gap-2' },
    '',
    el('BUTTON', { 'aria-label': 'Like' }),
    el('BUTTON', { 'aria-label': 'Share' }),
    el('BUTTON', { 'aria-label': 'Report' }),
  );
  const createButton = el('BUTTON', tour ? { 'data-tour': 'model:create' } : {}, '', el('P', {}, 'Create'));
  const createWrap = el('DIV', { class: 'relative flex w-full' }, '', createButton, el('DIV', {}, 'Recently loaded'));
  const createCard = el('DIV', CARD, '', el('DIV', { class: 'mantine-Stack-root' }, '', iconRow, ...(create ? [createWrap] : [])));
  const downloadCard = el(
    'DIV',
    { ...CARD, ...(tour ? { 'data-tour': 'model:download' } : {}) },
    '',
    el('DIV', {}, '', el('P', {}, 'Download')),
    el('A', { href: '/api/download/models/135867?fileId=99264' }, 'Download (217.87 MB)'),
  );
  const stack = el('DIV', { class: 'mantine-Stack-root' }, '', createCard, downloadCard);
  const details = el('DIV', { class: 'mantine-Accordion-root' }, 'Details');
  const sidebar = el('DIV', { class: 'RnmHKW_gridCol RnmHKW_sidebarCol' }, '', el('DIV', {}, '', stack, details));
  const body = el('BODY', {}, '', header, el('MAIN', {}, '', el('DIV', {}, 'gallery'), sidebar));
  return { body, header, iconRow, createButton, createWrap, createCard, downloadCard, stack };
}

describe('sidebar anchor', () => {
  it('places the panel between the Create card and the Download card', () => {
    const p = page();
    expect(findPanelAnchor(p.body)).toEqual({ parent: p.stack, before: p.downloadCard });
  });

  it('works without data-tour hooks (download link + Mantine card class)', () => {
    const p = page({ tour: false });
    expect(findDownloadCard(p.body)).toBe(p.downloadCard);
    expect(findPanelAnchor(p.body)).toEqual({ parent: p.stack, before: p.downloadCard });
  });

  it('falls back to after the Create card when there is no Download card', () => {
    const p = page();
    p.stack.children.splice(1, 1);
    expect(findPanelAnchor(p.body)).toEqual({ parent: p.stack, before: null });
  });

  it('returns null when the sidebar is not rendered (yet)', () => {
    expect(findPanelAnchor(el('BODY', {}, '', el('DIV', {}, 'loading')))).toBeNull();
  });

  it('ignores the header Create button and our own host', () => {
    const p = page({ tour: false });
    expect(findCreateButton(p.body)).toBe(p.createButton);
    const noSidebar = el('BODY', {}, '', p.header, el('DIV', { [OWN_HOST_ATTR]: '' }, '', el('DIV', CARD, '', el('BUTTON', {}, 'Create'))));
    expect(findCreateButton(noSidebar)).toBeNull();
  });

  it('hides the Create wrapper (with its badge) but never the icon row', () => {
    const p = page();
    expect(createHideTarget(p.createButton)).toBe(p.createWrap);
    // Button sitting directly next to other buttons: only the button itself.
    p.createWrap.append(el('BUTTON', {}, 'More'));
    expect(createHideTarget(p.createButton)).toBe(p.createButton);
  });

  it('is absent on models without generation support', () => {
    const p = page({ create: false });
    expect(findCreateButton(p.body)).toBeNull();
    expect(findPanelAnchor(p.body)?.before).toBe(p.downloadCard);
  });
});

describe('settings', () => {
  it('does not hide the Create button by default', () => {
    expect(DEFAULT_SETTINGS.hideCreateButton).toBe(false);
  });
});
