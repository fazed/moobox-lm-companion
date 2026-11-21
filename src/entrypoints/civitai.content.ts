import { defineContentScript } from 'wxt/utils/define-content-script';
import { clearCards, hasActiveCards, scanCards } from '@/content/cards';
import { ModelPanel } from '@/content/model-panel';
import { PAGE_CSS } from '@/content/styles';
import { parseModelUrl } from '@/lib/civitai-url';
import { modelInfoFromPage } from '@/lib/page-versions';
import { debounceMaxWait } from '@/lib/debounce';
import { getSettings, onSettingsChanged, updateSettings, type Settings } from '@/lib/settings';
import { createHideTarget, findCreateButton, findPanelAnchor, OWN_HOST_ATTR } from '@/lib/sidebar-anchor';

/** How long to wait for Civitai's sidebar before showing the floating panel. */
const ANCHOR_WAIT_MS = 2500;
const CREATE_MARK = 'data-lm-create';
const HIDE_CREATE_ATTR = 'data-lm-hide-create';

export default defineContentScript({
  matches: ['https://civitai.com/*', 'https://civitai.red/*', 'https://civitai.green/*'],
  runAt: 'document_idle',
  async main(ctx) {
    let settings: Settings = await getSettings();
    let panel: ModelPanel | null = null;

    const style = document.createElement('style');
    style.id = 'lm-ext-page-style';
    style.textContent = PAGE_CSS;
    document.head.append(style);

    const currentModel = (href = location.href) => parseModelUrl(href);

    /** Mount/unmount/update the model panel for the given/current URL (idempotent). */
    function syncPanel(href?: string): void {
      const ref = settings.showModelPanel ? currentModel(href) : null;
      if (!ref) {
        panel?.destroy();
        panel = null;
      } else if (panel && panel.modelId === ref.modelId) {
        panel.update(ref);
      } else {
        panel?.destroy();
        // The server-rendered page data names the versions at once (only
        // for the model the page was loaded with; it is not updated on
        // client-side navigation, and the model id is checked).
        panel = new ModelPanel(ref, modelInfoFromPage(document, ref.modelId));
        anchorWaitSince = null;
      }
      placePanel();
    }

    // Inline placement in the sidebar, with a floating fallback. Runs on every
    // (debounced) DOM change, so a node dropped by a React re-render or a new
    // sidebar after SPA navigation is picked up again; it is idempotent.
    let anchorWaitSince: number | null = null;
    let anchorTimer: number | undefined;
    function placePanel(): void {
      clearTimeout(anchorTimer);
      if (!panel) return;
      const point = findPanelAnchor(document.body);
      if (point) {
        panel.placeInline(point);
        anchorWaitSince = null;
        return;
      }
      if (panel.mode === 'floating') return;
      anchorWaitSince ??= Date.now();
      const left = ANCHOR_WAIT_MS - (Date.now() - anchorWaitSince);
      if (left <= 0) panel.placeFloating();
      else anchorTimer = window.setTimeout(placePanel, left);
    }

    /** Mark Civitai's Create button and apply the "hide" setting via CSS. */
    function syncCreateButton(): void {
      const onModelPage = !!currentModel();
      document.documentElement.toggleAttribute(HIDE_CREATE_ATTR, onModelPage && settings.hideCreateButton);
      if (!onModelPage) return;
      const button = findCreateButton(document.body);
      if (!button) return;
      const target = createHideTarget(button);
      if (!target.hasAttribute(CREATE_MARK)) target.setAttribute(CREATE_MARK, '');
    }

    // Debounced, but runs at least once a second while the feed keeps mutating
    // (scrolling a virtualised grid produces a continuous stream).
    const scanner = debounceMaxWait(() => {
      placePanel();
      syncCreateButton();
      void scanCards({
        enabled: settings.showCardBadges,
        hideInLibrary: settings.hideInLibrary,
        currentModelId: currentModel()?.modelId ?? null,
        // A scan skipped while another one awaited the backend runs again.
        requestScan: () => scheduleScan(),
      });
    }, 1000);
    const scheduleScan = (delay = 300) => scanner.schedule(delay);

    // Civitai is a Next.js SPA: react to client-side navigation and DOM churn.
    // With the Navigation API (Chrome), WXT fires this from the `navigate`
    // event, i.e. *before* location.href changes: use the event's newUrl, or
    // the panel would show the previous page's model.
    ctx.addEventListener(window, 'wxt:locationchange', (e) => {
      syncPanel(e.newUrl.href);
      scheduleScan();
    });

    // While the panel is not on the page at all (sidebar still rendering, or a
    // re-render dropped it), look for the anchor on the next frame instead of
    // waiting for the debounced scan. A floating panel is moved inline by the
    // debounced scan, so a page without a sidebar is not searched per frame.
    let placeFrame: number | undefined;
    const placeSoon = () => {
      if (placeFrame !== undefined || !panel || panel.mode !== null) return;
      placeFrame = requestAnimationFrame(() => {
        placeFrame = undefined;
        placePanel();
      });
    };

    const observer = new MutationObserver((mutations) => {
      // Ignore mutations caused only by our own badges.
      // Our own badges and panel host do not count when added. Removals do
      // (except badges): a re-render may drop the inline panel, and the
      // resulting re-placement is idempotent, so this cannot loop.
      const isBadge = (n: Node) => n instanceof HTMLElement && n.classList.contains('lm-ext-badge');
      const isOwn = (n: Node) => isBadge(n) || (n instanceof HTMLElement && n.hasAttribute(OWN_HOST_ATTR));
      const relevant = mutations.some(
        (m) =>
          m.type === 'attributes' ||
          Array.from(m.addedNodes).some((n) => !isOwn(n)) ||
          Array.from(m.removedNodes).some((n) => !isBadge(n)),
      );
      if (relevant) {
        placeSoon();
        scheduleScan();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    ctx.onInvalidated(() => {
      observer.disconnect();
      scanner.cancel();
      clearTimeout(anchorTimer);
      if (placeFrame !== undefined) cancelAnimationFrame(placeFrame);
      panel?.destroy();
      clearCards();
      style.remove();
      document.documentElement.removeAttribute(HIDE_CREATE_ATTR);
    });

    // Periodic rescan keeps queue/progress badges current.
    ctx.setInterval(() => {
      if (!document.hidden && hasActiveCards()) scheduleScan(0);
    }, 5000);

    ctx.addEventListener(
      window,
      'keydown',
      (e) => {
        if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
          e.preventDefault();
          void updateSettings({ hideInLibrary: !settings.hideInLibrary });
        }
      },
      { capture: true },
    );

    const offSettings = onSettingsChanged((next) => {
      settings = next;
      if (!settings.showCardBadges) clearCards();
      syncPanel();
      syncCreateButton();
      scheduleScan(0);
    });
    ctx.onInvalidated(offSettings);

    syncPanel();
    scheduleScan(0);
  },
});
