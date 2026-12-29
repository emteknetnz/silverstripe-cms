import { defineConfig } from 'vite';
import { createModuleBuild } from '../../../vite.module';

export default defineConfig(({ mode }) => ({
  ...createModuleBuild({
    root: import.meta.dirname,
    entries: {
      'fields/AnchorSelectorField': 'client/src/fields/AnchorSelectorField.tsx',
      'fields/SiteTreeURLSegmentField': 'client/src/fields/SiteTreeURLSegmentField.tsx',
      'sections/PagesSection': 'client/src/sections/PagesSection.tsx',
    },
    cssFileName: 'cms',
    mode,
  }),
}));
