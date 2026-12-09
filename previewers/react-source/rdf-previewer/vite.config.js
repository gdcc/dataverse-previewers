import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    cssCodeSplit: false,
    rollupOptions: {
      input: 'RDFPreview.html',
      output: {
        entryFileNames: 'js/rdf.js',
        chunkFileNames: 'js/[name].js',
        assetFileNames: (a) =>
          a.name?.endsWith('.css') ? 'css/rdf.css' : 'assets/[name][extname]',
        inlineDynamicImports: true,
      },
    },
  },
});