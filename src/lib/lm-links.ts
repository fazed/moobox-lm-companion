/**
 * Links into LoRA Manager's own web UI. It has no deep links for the
 * settings modal or for auto organize, so both open the LoRAs page and a
 * hint says where to click.
 */

/** LoRA Manager's LoRAs page on the configured backend. */
export function lmPageUrl(backendUrl: string): string {
  return new URL('/loras', backendUrl).toString();
}

export const LM_SETTINGS_HINT =
  'click the gear icon at the top right of LoRA Manager. Parallel queue downloads are under General > Downloads, default download folders under Library > Default Roots, folder and filename templates and auto organize options under Organization.';

export const LM_AUTO_ORGANIZE_HINT =
  'on the LoRAs (or Checkpoints/Embeddings) page, click Bulk in the toolbar, select models (Ctrl+A selects the visible models), then right-click and choose "Auto-Organize Selected".';
