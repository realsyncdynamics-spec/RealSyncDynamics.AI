/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * Vitest config — separate from vite.config.ts to keep the build config
 * focused on production bundling. Tests run in jsdom with React + Testing
 * Library; setup file wires the jest-dom matchers (toBeInTheDocument, etc.)
 *
 * Run:
 *   npm test          one-shot run
 *   npm run test:watch   re-run on change
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.{test,spec}.{ts,tsx}'],
    css: false,
    // Mehrere Ratschen lesen den ganzen Quellbaum synchron (readdirSync/
    // readFileSync über src/). Unter Windows (NTFS, Virenscanner) dauert das
    // 10–25 s statt < 1 s und reisst das Standardlimit von 5 s. Linux/CI
    // bleibt beim Vitest-Standard.
    testTimeout: process.platform === 'win32' ? 60_000 : 5_000,
  },
});
