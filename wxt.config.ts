import { defineConfig } from 'wxt';
import { extensionManifest } from './config/manifest';

// Manifest fields (permissions, Firefox add-on id, data consent) live in
// config/manifest.ts so tests can check them without a build.
export default defineConfig({
  srcDir: 'src',
  imports: false,
  manifest: ({ browser }) => extensionManifest(browser),
});
