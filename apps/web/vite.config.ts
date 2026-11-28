import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { NO_FLASH_SCRIPT } from './src/theme/no-flash.ts'

/** Inlines the theme script in <head> so the right theme paints before any JS bundle loads. */
function noFlashScript(): Plugin {
  return {
    name: 'autodm:no-flash-script',
    transformIndexHtml: () => [{ tag: 'script', children: NO_FLASH_SCRIPT, injectTo: 'head-prepend' }],
  }
}

export default defineConfig({
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss(), noFlashScript()],
  build: { manifest: true },
})
