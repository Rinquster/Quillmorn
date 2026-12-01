import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  resolve: {
    // Both packages' CommonJS browser builds preserve the callable WASM loader.
    alias: [
      { find: /^hunspell-asm$/, replacement: "hunspell-asm/dist/cjs/index.js" },
      { find: /^emscripten-wasm-loader$/, replacement: "emscripten-wasm-loader/dist/cjs/index.js" },
    ],
  },
  build: {
    license: { fileName: "licenses.md" },
    rollupOptions: { output: { manualChunks: { "html-parser": ["parse5"] } } },
  },
});
