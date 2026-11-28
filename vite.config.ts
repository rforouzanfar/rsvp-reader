import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the static build works from any path (e.g. GitHub Pages).
  base: './',
  // pdf.js ships modern syntax (including top-level await).
  build: { target: 'es2022' },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
