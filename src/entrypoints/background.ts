import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { backend } from '@/background/backend';
import { enqueue, queueAction, refresh, snapshot } from '@/background/queue-runner';
import { cardsStatus, invalidate, modelStatus } from '@/background/status-cache';
import { listen } from '@/lib/messages';
import { recordDownloadOrigin, recordLastOrigin } from '@/lib/origin-store';
import { getSettings, onSettingsChanged, updateSettings } from '@/lib/settings';

const TICK = 'lm-tick';

export default defineBackground({
  main() {
    // Periodic tick: refresh badge and start queued downloads. 30s is the
    // minimum alarm period in Chrome; the popup polls faster while open.
    const ensureAlarm = () => browser.alarms.create(TICK, { periodInMinutes: 0.5 });
    browser.runtime.onInstalled.addListener(ensureAlarm);
    browser.runtime.onStartup.addListener(ensureAlarm);
    void browser.alarms.get(TICK).then((a) => {
      if (!a) void ensureAlarm();
    });

    browser.alarms.onAlarm.addListener(() => {
      void refresh().catch(() => undefined);
    });

    onSettingsChanged(() => void refresh().catch(() => undefined));

    listen({
      async health() {
        const api = await backend();
        try {
          await api.healthCheck();
          return { ok: true, backendUrl: api.baseUrl };
        } catch (err) {
          return { ok: false, backendUrl: api.baseUrl, error: (err as Error).message };
        }
      },
      snapshot: () => snapshot(),
      async 'queue-action'(req) {
        await queueAction(req.action, req.downloadId, req.historyId);
        return { ok: true };
      },
      async 'clear-queue'(req) {
        await (await backend()).clearQueue(req.status);
        await refresh().catch(() => undefined);
        return { ok: true };
      },
      async 'clear-history'(req) {
        await (await backend()).clearHistory(req.status);
        return { ok: true };
      },
      async 'retry-all'() {
        await (await backend()).retryAllFailed();
        await refresh().catch(() => undefined);
        return { ok: true };
      },
      async 'set-queue-paused'(req) {
        await updateSettings({ queuePaused: req.paused });
        return { ok: true };
      },
      'model-status': (req) => modelStatus(req.modelId, req.force),
      'cards-status': (req) => cardsStatus(req.modelIds),
      async enqueue(req, sender) {
        const res = await enqueue(req);
        invalidate(req.modelId);
        // Remember which Civitai site this came from, for links in the popup.
        // Only the sender's own (browser-reported) URL counts, never the payload.
        await recordDownloadOrigin(sender.url, req.modelId, req.versionId).catch(() => undefined);
        return { ok: true, ...res };
      },
    }, (sender) => void recordLastOrigin(sender.url).catch(() => undefined));

    void getSettings().then(() => refresh().catch(() => undefined));
  },
});
