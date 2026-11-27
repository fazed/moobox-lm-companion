/**
 * Manifest fields shared by wxt.config.ts and the tests.
 *
 * WXT adds the remaining fields itself, including `version`, which it copies
 * from package.json at build time: do not set `version` here.
 */

/**
 * Firefox add-on id. Never change it: Firefox and addons.mozilla.org identify
 * the add-on by this id, so a new id is a different add-on (existing installs
 * do not upgrade and lose their stored settings).
 */
export const GECKO_ID = 'lm-civitai-private@local';

/**
 * Firefox 140 is the first desktop version with the built-in data collection
 * consent (`data_collection_permissions`); AMO's validator flags the key when
 * strict_min_version is lower. 140 is also an ESR release.
 */
export const FIREFOX_MIN_VERSION = '140.0';

// Loopback hosts are granted up front (any port). Other hosts are requested
// at runtime from the options page via optional_host_permissions.
const LOOPBACK_HOSTS = ['http://127.0.0.1/*', 'http://localhost/*'];

/** The manifest fields for one target browser (`chrome`, `firefox`, ...). */
export function extensionManifest(browser: string) {
  return {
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
              id: GECKO_ID,
              strict_min_version: FIREFOX_MIN_VERSION,
              // Talks only to the user's own backend; no data is collected.
              data_collection_permissions: { required: ['none'] },
              // No update_url: the repository is private, so there is no
              // public HTTPS location for an update manifest. Upgrades are
              // manual (install the newer signed XPI over the old one).
            },
          },
        }
      : {}),
  };
}
