import { build } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function runBuild() {
  console.log('Building popup and options pages...');
  // 1. Build React UI pages using vite.config.ts
  await build({
    configFile: path.resolve(__dirname, 'vite.config.ts'),
  });

  console.log('Building background service worker...');
  // 2a. Build background.ts
  await build({
    configFile: false,
    build: {
      emptyOutDir: false,
      outDir: path.resolve(__dirname, 'dist'),
      rollupOptions: {
        input: path.resolve(__dirname, 'src/background/index.ts'),
        output: {
          entryFileNames: 'background.js',
          format: 'iife',
        },
      },
    },
  });

  console.log('Building content script...');
  // 2b. Build content.ts
  await build({
    configFile: false,
    build: {
      emptyOutDir: false,
      outDir: path.resolve(__dirname, 'dist'),
      rollupOptions: {
        input: path.resolve(__dirname, 'src/content/index.ts'),
        output: {
          entryFileNames: 'content.js',
          format: 'iife',
        },
      },
    },
  });
  console.log('Build completed successfully!');
}

runBuild().catch((err) => {
  console.error('Build process failed:', err);
  process.exit(1);
});
