import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths work both at a domain root and under /tempest-ocean-web/ on Pages.
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['src/__tests__/**/*.test.ts'], testTimeout: 120_000 },
});
