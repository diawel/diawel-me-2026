// サイトと公開用リポジトリ（/git）を、同じWorkerの静的ファイルで配る。ビルドは npm run build、出すのは npm run deploy
import { defineConfig } from 'cf/config'

export default defineConfig({
  accountId: 'be4cb38fc433f80b6acdb52b77039267', // Diawel
  worker: {
    name: 'diawel-me',
    compatibilityDate: '2026-12-16',
    // /projects/chronotube → chronotube.html（末尾の / なし）。ないページは 404.html
    assets: { htmlHandling: 'drop-trailing-slash', notFoundHandling: '404-page' },
    domains: ['diawel.me', 'www.diawel.me'],
    workersDev: false,
    previewUrls: false,
  },
})
