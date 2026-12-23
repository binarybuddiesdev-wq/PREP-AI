import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig(({ command }) => {
  // The shared root .env sets NODE_ENV=development, which would turn a build into a dev build.
  if (command === 'build') process.env.NODE_ENV = 'production';

  return {
    envDir: path.resolve(import.meta.dirname, '..'),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
  };
});
