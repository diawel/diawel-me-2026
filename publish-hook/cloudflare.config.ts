// Notion から publish を起動するWorker。出すのは cd publish-hook && npx cf deploy
import { defineConfig } from 'cf/config'

export default defineConfig({
  accountId: 'be4cb38fc433f80b6acdb52b77039267', // Diawel
  worker: {
    name: 'diawel-me-publish',
    entrypoint: './index.js',
    compatibilityDate: '2026-12-16',
    workersDev: process.env.CF_WORKERS_DEV !== '0',
    previewUrls: false, // 版ごとのURLは Access の外になりうるので出さない
  },
})
