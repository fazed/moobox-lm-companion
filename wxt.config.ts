import { defineConfig } from 'wxt';

// Loopback hosts are granted up front (any port). Other hosts are requested
// at runtime from the options page via optional_host_permissions.
const LOOPBACK_HOSTS = ['http://127.0.0.1/*', 'http://localhost/*'];

export default defineConfig({
  srcDir: 'src',
  imports: false,
  manifest: ({ browser }) => ({
    name: 'LM Civitai (private)',
    description: 'Send Civitai models to the ComfyUI LoRA Manager download queue.',
    // activeTab: the popup reads the active tab URL (supported-site notice)
    // without the broad `tabs` permission; granted when the toolbar button is clicked.
    permissions: ['storage', 'alarms', 'activeTab'],
    host_permissions: LOOPBACK_HOSTS,
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    action: { default_title: 'LoRA Manager downloads' },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'lm-civitai-private@local',
              strict_min_version: '128.0',
              // Talks only to the user's own backend; no data is collected.
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
