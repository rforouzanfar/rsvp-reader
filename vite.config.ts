import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

/**
 * Emits `sw.js` with a precache list of every file in the build, so the
 * hosted app works offline once it has been opened.
 */
function serviceWorker(): Plugin {
  return {
    name: 'rsvp-reader:service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256');
      const files: string[] = [];
      for (const [fileName, out] of Object.entries(bundle)) {
        if (fileName.endsWith('.map')) continue;
        files.push(fileName);
        hash.update(fileName).update(out.type === 'chunk' ? out.code : out.source);
      }
      for (const path of listFiles('public')) {
        const fileName = relative('public', path).split(sep).join('/');
        files.push(fileName);
        hash.update(fileName).update(readFileSync(path));
      }
      const template = readFileSync('src/service-worker.js', 'utf8');
      if (template.split('__VERSION__').length !== 2 || template.split('__PRECACHE__').length !== 2) {
        this.error('src/service-worker.js must contain __VERSION__ and __PRECACHE__ exactly once');
      }
      const source = template
        .replace('__VERSION__', hash.update(template).digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(['./', ...files.sort()]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // Relative base so the same build works on GitHub Pages (/rsvp-reader/)
  // and inside the iOS/Android apps.
  base: './',
  plugins: [serviceWorker()],
  // Oldest engines we support: iOS 15 (module workers, top-level await) and
  // current Android System WebView / desktop browsers.
  build: { target: ['safari15', 'chrome96', 'firefox96', 'edge96'] },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
