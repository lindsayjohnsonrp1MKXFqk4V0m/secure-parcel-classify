import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// Custom plugin to fix CommonJS imports for Zama FHE SDK
const fixCommonJSImports = () => ({
  name: 'fix-commonjs-imports',
  transform(code: string, id: string) {
    if (id.includes('@zama-fhe/relayer-sdk/lib/web.js')) {
      let fixed = code;

      // Fix keccak import
      fixed = fixed.replace(
        /import\s+(\w+)\s+from\s+['"]keccak['"]/g,
        "import * as $1Module from 'keccak'; const $1 = $1Module.default || $1Module"
      );

      // Fix fetch-retry import
      fixed = fixed.replace(
        /import\s+(\w+)\s+from\s+['"]fetch-retry['"]/g,
        "import * as $1Module from 'fetch-retry'; const $1 = $1Module.default || $1Module"
      );

      return { code: fixed, map: null };
    }
    return null;
  },
});

const polyfillAliases = {
  buffer: path.resolve(__dirname, "node_modules/buffer/index.js"),
  events: path.resolve(__dirname, "node_modules/events/events.js"),
  util: path.resolve(__dirname, "node_modules/util/util.js"),
  stream: path.resolve(__dirname, "node_modules/stream-browserify/index.js"),
  "stream-browserify": path.resolve(__dirname, "node_modules/stream-browserify/index.js"),
  process: path.resolve(__dirname, "node_modules/process/browser.js"),
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    fixCommonJSImports(),
    mode === "development" && componentTagger()
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      ...polyfillAliases,
    },
  },
  define: {
    'global': 'globalThis',
    'process.env': '{}',
  },
  optimizeDeps: {
    exclude: ['@zama-fhe/relayer-sdk'],
    include: [
      'keccak',
      'fetch-retry',
      'buffer',
      'events',
      'process',
      'util',
      'stream-browserify'
    ],
    esbuildOptions: {
      target: 'esnext',
      define: {
        global: 'globalThis',
      },
    },
  },
  build: {
    target: 'esnext',
    commonjsOptions: {
      include: [/keccak/, /fetch-retry/, /node_modules/],
      transformMixedEsModules: true,
    },
  },
}));
