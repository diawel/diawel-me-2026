import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://diawel.me',
  trailingSlash: 'never',
  build: { format: 'file' },
})
