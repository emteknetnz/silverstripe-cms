import { defineConfig } from 'vite';
import { createModuleBuild } from '../../../vite.module';

export default defineConfig(({ mode }) => ({
  ...createModuleBuild({
    root: import.meta.dirname,
    entries: {
      'sections/PagesSection': 'client/src/sections/PagesSection.tsx',
    },
    cssFileName: 'cms',
    mode,
  }),
}));
