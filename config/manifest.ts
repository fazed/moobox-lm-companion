/**
 * Manifest fields shared by wxt.config.ts and the tests.
 *
 * WXT adds the remaining fields itself, including `version`, which it copies
 * from package.json at build time: do not set `version` here.
 */

/**
 * Firefox add-on id. Do not change it lightly: Firefox and addons.mozilla.org
 * identify the add-on by this id, so a new id is a different add-on (existing
 * installs do not upgrade and lose their stored settings, and the first AMO
 * submission is manual). Changed once, in 0.4.0, to match the product name;
 * see docs/DEVELOPMENT.md, "Migrating from ... to moobox-lm@local".
 */
export const GECKO_ID = 'moobox-lm@local';

/**
 * Firefox 140 is the first desktop version with the built-in data collection
 * consent (`data_collection_permissions`); AMO's validator flags the key when
 * strict_min_version is lower. 140 is also an ESR release.
 */
export const FIREFOX_MIN_VERSION = '140.0';

/** Product name (manifest `name`, page headings). The backend is "MooBox LM"; this extension is its companion. */
export const PRODUCT_NAME = 'MooBox LM Companion';

/** Extension icon sizes; files in public/icon/<size>.png (made by `bun run icons`). */
export const ICON_SIZES = [16, 32, 48, 96, 128] as const;
const ICONS = Object.fromEntries(ICON_SIZES.map((s) => [String(s), `icon/${s}.png`]));

/** Zip file names (`bun run zip` / `zip:firefox`): moobox-lm-<version>-<browser>.zip. */
export const ZIP_PREFIX = 'moobox-lm';
export const ZIP_ARTIFACT_TEMPLATE = `${ZIP_PREFIX}-{{packageVersion}}-{{browser}}.zip`;
export const ZIP_SOURCES_TEMPLATE = `${ZIP_PREFIX}-{{packageVersion}}-sources.zip`;

// Loopback hosts are granted up front (any port). Other hosts are requested
// at runtime from the options page via optional_host_permissions.
const LOOPBACK_HOSTS = ['http://127.0.0.1/*', 'http://localhost/*'];

/**
 * Firefox's default MV3 policy is "script-src 'self'; upgrade-insecure-requests;",
 * which rewrites the extension's http:// requests to https:// (loopback is
 * exempt). A MooBox LM on another computer only speaks plain http, so those
 * requests failed ("CORS request did not succeed"). This is Chrome's default
 * policy, without the upgrade.
 */
const EXTENSION_PAGES_CSP = "script-src 'self'; object-src 'self';";

/** The manifest fields for one target browser (`chrome`, `firefox`, ...). */
export function extensionManifest(browser: string) {
  return {
    name: PRODUCT_NAME,
    description: 'Private companion for MooBox LM: send Civitai models to the MooBox LM download queue.',
    icons: ICONS,
    // activeTab: the popup reads the active tab URL (supported-site notice)
    // without the broad `tabs` permission; granted when the toolbar button is clicked.
    permissions: ['storage', 'alarms', 'activeTab'],
    host_permissions: LOOPBACK_HOSTS,
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    content_security_policy: { extension_pages: EXTENSION_PAGES_CSP },
    action: { default_title: `${PRODUCT_NAME}: MooBox LM downloads`, default_icon: ICONS },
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
