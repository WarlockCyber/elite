import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        objects: 'objects.html',
        editor: 'editor.html',
      },
    },
  },
});
