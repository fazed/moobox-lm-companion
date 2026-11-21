import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { backend } from '@/background/backend';
import { enqueue, enqueueMany, queueAction, refresh, setQueuePaused, snapshot } from '@/background/queue';
import { lmInterfaceInfo, openModelInLm } from '@/background/lm-ui';
import { cardsStatus, invalidate, modelStatus } from '@/background/status-cache';
import { errorFields } from '@/lib/error-kind';
import { listen } from '@/lib/messages';
import { recordDownloadOrigin, recordLastOrigin } from '@/lib/origin-store';
import { getSettings, onSettingsChanged } from '@/lib/settings';

const TICK = 'lm-tick';

export default defineBackground({
  main() {
    // Periodic tick: refresh the badge counter. The backend worker starts
    // queued downloads; 30s is the minimum alarm period in Chrome and the
    // popup polls faster while open.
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
          // Keep the kind/status so the UI can tell "no connection" from "answered with an error".
          return { ok: false, backendUrl: api.baseUrl, ...errorFields(err) };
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
        await setQueuePaused(req.paused);
        return { ok: true };
      },
      'model-status': (req) => modelStatus(req.modelId, { force: req.force, wait: req.wait ?? true }),
      'cards-status': (req) => cardsStatus(req.modelIds),
      async enqueue(req, sender) {
        const res = await enqueue(req);
        invalidate(req.modelId);
        // Remember which Civitai site this came from, for links in the popup.
        // Only the sender's own (browser-reported) URL counts, never the payload.
        await recordDownloadOrigin(sender.url, req.modelId, req.versionId).catch(() => undefined);
        return { ok: true, ...res };
      },
      async 'enqueue-many'(req, sender) {
        const items = Array.isArray(req.items) ? req.items : [];
        const results = await enqueueMany(items);
        for (const [i, r] of results.entries()) {
          if (r.error !== undefined) continue;
          const item = items[i]!;
          invalidate(item.modelId);
          await recordDownloadOrigin(sender.url, item.modelId, item.versionId).catch(() => undefined);
        }
        return { results };
      },
      'lm-interface': (req) => lmInterfaceInfo({ force: req.force }),
      'open-in-lm': async (req) => {
        const modelId = Number(req.modelId);
        if (!Number.isSafeInteger(modelId) || modelId <= 0) throw new Error('Invalid model id');
        const versionId = Number.isSafeInteger(req.versionId) && (req.versionId as number) > 0 ? req.versionId : null;
        return openModelInLm(modelId, versionId, typeof req.modelName === 'string' ? req.modelName : '');
      },
    },(sender) => void recordLastOrigin(sender.url).catch(() => undefined));

    void getSettings().then(() => refresh().catch(() => undefined));
  },
});
