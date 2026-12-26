import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base ensures the static build works on any CDN subpath or root domain.
export default defineConfig({
  base: './',
  plugins: [react()],
});
