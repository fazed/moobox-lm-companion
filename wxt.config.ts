import { defineConfig } from 'wxt';
import { ZIP_ARTIFACT_TEMPLATE, ZIP_SOURCES_TEMPLATE, extensionManifest } from './config/manifest';

// Manifest fields (name, icons, permissions, Firefox add-on id, data consent)
// live in config/manifest.ts so tests can check them without a build.
export default defineConfig({
  srcDir: 'src',
  imports: false,
  manifest: ({ browser }) => extensionManifest(browser),
  zip: {
    artifactTemplate: ZIP_ARTIFACT_TEMPLATE,
    sourcesTemplate: ZIP_SOURCES_TEMPLATE,
  },
});
