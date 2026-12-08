import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',                       // relative paths in RDFPreview.html
  build: {
    outDir: 'dist',
    cssCodeSplit: false,
    rollupOptions: {
      input: 'RDFPreview.html',
      output: {
        entryFileNames: 'js/rdf.js',   // no hashes, so `files:` stays stable
        chunkFileNames: 'js/[name].js',
        assetFileNames: (a) =>
          a.name?.endsWith('.css') ? 'css/rdf.css' : 'assets/[name][extname]',
        inlineDynamicImports: true,    // see note below
      },
    },
  },
});