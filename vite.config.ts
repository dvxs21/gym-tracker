import { defineConfig } from 'vitest/config';

// GitHub Pages serves a project site at https://<user>.github.io/<repo>/.
// The deploy workflow sets BASE_PATH from the repository name; local production
// builds default to /gym-tracker/ so `npm run preview` mimics Pages.
// The dev server always runs at /.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'serve' && !isPreview ? '/' : normalizeBase(process.env.BASE_PATH ?? '/gym-tracker/'),
  build: { target: 'es2022' },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}));

function normalizeBase(base: string): string {
  let b = base.trim();
  if (!b.startsWith('/')) b = '/' + b;
  if (!b.endsWith('/')) b += '/';
  return b;
}
