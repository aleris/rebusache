import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const PUZZLE_INDEX_PATH = fileURLToPath(
  new URL('./public/puzzles/index.json', import.meta.url),
);
const VIRTUAL_PUZZLE_INDEX_ID = 'virtual:puzzle-index';
const RESOLVED_PUZZLE_INDEX_ID = `\0${VIRTUAL_PUZZLE_INDEX_ID}`;

// Fonts used above the fold on the landing page. Preloading starts the downloads
// during HTML parsing so first paint already uses the final font metrics.
const PRELOAD_FONT_PREFIXES = [
  'playfair-display-latin-wght-normal',
  'playfair-display-latin-ext-wght-normal',
  'playfair-display-latin-wght-italic',
  'playfair-display-latin-ext-wght-italic',
  'newsreader-latin-wght-normal',
  'newsreader-latin-ext-wght-normal',
  'newsreader-latin-wght-italic',
  'newsreader-latin-ext-wght-italic',
  'plus-jakarta-sans-latin-wght-normal',
  'plus-jakarta-sans-latin-ext-wght-normal',
];

function puzzleIndexPlugin(): Plugin {
  return {
    name: 'puzzle-index',
    resolveId(id) {
      if (id === VIRTUAL_PUZZLE_INDEX_ID) return RESOLVED_PUZZLE_INDEX_ID;
    },
    load(id) {
      if (id !== RESOLVED_PUZZLE_INDEX_ID) return;
      this.addWatchFile(PUZZLE_INDEX_PATH);
      return `export default ${readFileSync(PUZZLE_INDEX_PATH, 'utf8')};`;
    },
  };
}

function fontPreloadPlugin(): Plugin {
  return {
    name: 'font-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const tags: HtmlTagDescriptor[] = [];
        for (const fileName of Object.keys(ctx.bundle)) {
          if (!fileName.endsWith('.woff2')) continue;
          const base = fileName.slice(fileName.lastIndexOf('/') + 1);
          if (
            !PRELOAD_FONT_PREFIXES.some((prefix) =>
              base.startsWith(`${prefix}-`),
            )
          ) {
            continue;
          }
          tags.push({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `./${fileName}`,
              crossorigin: true,
            },
            injectTo: 'head-prepend',
          });
        }
        return { html, tags };
      },
    },
  };
}

// Relative base ensures the static build works on any CDN subpath or root domain.
export default defineConfig({
  base: './',
  plugins: [puzzleIndexPlugin(), fontPreloadPlugin(), react()],
});
