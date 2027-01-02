import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Same API proxy for the dev server and `vite preview` (production build on
// :3001), so profiling and e2e runs can target either.
const apiProxy = {
  '/api': {
    target: 'http://localhost:3000',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
    ws: true,
  },
};

// `--mode live` (bun run dev:live): the API is singspree.com's own, for working
// on the frontend without a backend on this machine (CONTRIBUTING.md).
const LIVE = 'https://singspree.com';
const liveApiProxy = {
  '/api': {
    target: LIVE,
    changeOrigin: true,
    ws: true,
    // The live API opens a party's socket for its own pages only: any other
    // Origin gets a 403.
    headers: { origin: LIVE },
  },
};
// A port of its own, and no other: the end-to-end tests go to :3001
// (playwright.config.ts) and start parties and bot singers there, which must
// never be the live site's.
const LIVE_PORT = 3003;

const serverOptions = (live: boolean) => ({
  port: live ? LIVE_PORT : 3001,
  strictPort: live,
  host: true,
  proxy: live ? liveApiProxy : apiProxy,
});

export default defineConfig(({ isSsrBuild, mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
  ],
  assetsInclude: ['**/*.bin'], // (the speaker network's weights, which its test reads with ?inline)
  server: serverOptions(mode === 'live'),
  preview: serverOptions(mode === 'live'),
  build: {
    // TV browsers run years-old WebViews (a Fire OS 7 stick is the case that
    // found this), and Vite's default target assumes far more. Lowering it
    // makes the build lower the syntax they cannot handle, for ~2.5 kB gzip:
    //   - CSS `inset: 0` (Chrome 87) -> top/right/bottom/left. Unsupported, it
    //     is simply dropped, and the video stage collapsed to 0x0: YouTube
    //     played the audio into an invisible iframe.
    //   - oklch() (Chrome 111) -> rgb. color-mix() Tailwind already guards
    //     behind @supports, which is why the colours survived and the video
    //     did not.
    //   - `||=` and `??` (Chrome 85), which older engines cannot even parse.
    target: ['chrome79', 'safari13'],
    outDir: 'build',
    // The prerenderer is a Node script that reads nothing out of public/, but
    // an SSR build copies the whole directory next to it — 810 kB, most of it
    // the two ONNX models — on every build, for nothing.
    copyPublicDir: !isSsrBuild,
  },
  optimizeDeps: {
    // Only the opt-in WebGPU pitch worker imports the stock ONNX runtime (the
    // WASM one is our own build, src/vendor/ort-minimal), so the dev server
    // would discover it on the first "join singing", re-optimise, and reload
    // the page mid-permission-prompt. Pre-bundle it with everything else instead.
    include: ['onnxruntime-web/webgpu'],
  },
  test: {
    testTimeout: 30000, // ONNX model loading can be slow
    exclude: ['**/e2e/**', '**/node_modules/**', '**/dist/**', '**/build/**'],
  },
}));
