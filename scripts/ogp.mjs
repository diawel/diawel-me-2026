// OGP画像（1200×630の静止画PNG）。モックと同じHTMLとCSSを、ヘッドレスのChromeで撮る
//   サイト：3-a1（左下に名前、右下に灰色の等幅の git clone、右上に5×5の点の印）
//   プロジェクト：C（文字だけ。分類、名前を大きく、説明、下にサイト名）
// 中身が同じなら撮り直さない。ファイル名に中身のハッシュを入れるので、SNSの画像の控えも中身と一緒に変わる
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { markCells, LIGHT } from '../src/lib/dots.js'

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CHROME = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome')

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const logoPaths = fs.readFileSync(path.join(repo, 'src/components/Logo.astro'), 'utf8').match(/<path d="[^"]+"\/>/g).join('')
const logo = (h) => `<svg class="logo" viewBox="0 0 222 54" style="height:${h}px" aria-hidden="true">${logoPaths}</svg>`
// 印：55pxに5×5。モックの canvas と同じく、1マス11pxに10pxの点
const mark = `<svg class="tr" width="55" height="55" viewBox="0 0 55 55">${markCells(0, LIGHT.holoL).map((c) => `<rect x="${c.i * 11}" y="${c.j * 11}" width="10" height="10" fill="${c.color}"/>`).join('')}</svg>`

const page = (body) => `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<style>
/*FONTS*/
@font-face{font-family:'Source Sans 3 adj';font-weight:200 900;src:url(/fonts/source-sans-3-adj.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;size-adjust:123.5%}
html,body{margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#f2f2f2;position:relative;color:#121212;font-family:'Source Sans 3 adj','BIZ UDPGothic',sans-serif;font-weight:375;line-height:1.6;-webkit-font-smoothing:antialiased}
p{margin:0}
.logo{display:block;width:auto;fill:currentColor}
.tr{position:absolute;right:96px;top:96px}
.bl{position:absolute;left:96px;bottom:96px}
/* コマンドのベースラインを名前のベースラインにそろえる */
.cmd{position:absolute;right:96px;bottom:89px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:24px;line-height:1.4;font-weight:400;color:#5d5d5d}
.pad{position:absolute;inset:0;padding:72px 80px;display:flex;flex-direction:column;gap:16px}
.meta{font-size:30px;color:#5d5d5d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 長い名前・説明は2行で省いて、下のサイト名を押し出さない。分類は1行。下の余白は、省いたときにgやjの下が切れないように */
.name{font-size:88px;font-weight:540;line-height:1.25;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;padding-bottom:.12em;margin-bottom:-.12em}
.sum{font-size:32px;line-height:1.5;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.foot{margin-top:auto}
</style></head><body>${body}</body></html>`

export const siteOgp = () => page(`${mark}<div class="bl">${logo(80)}</div><p class="cmd">git clone https://diawel.me/git</p>`)
export const projectOgp = (p) => page(`<div class="pad">${p.tags.length ? `<p class="meta">${esc(p.tags.join(' / '))}</p>` : ''}<p class="name">${esc(p.title)}</p><p class="sum">${esc(p.summary)}</p><div class="foot">${logo(44)}</div></div>`)

// html を撮って dir/<name>-<ハッシュ>.png に置き、/og/… のパスを返す。同じ中身ならそのまま
export function renderOgp(html, dir, name) {
  const file = `${name}-${crypto.createHash('sha256').update(html).digest('hex').slice(0, 8)}.png`
  const out = path.join(dir, file)
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true })
    const tmp = path.join(dir, `.${name}.html`)
    // 書体はこのマシンのファイルを指す（場所はマシンごとに違うので、ハッシュの後で入れる）。和文は絞らずに元の書体をそのまま使う
    const pub = pathToFileURL(path.join(repo, 'public')).href
    const biz = (w, f) => `@font-face{font-family:'BIZ UDPGothic';font-weight:${w};src:url(${pathToFileURL(path.join(repo, 'scripts/fonts/biz', f)).href}) format('truetype')}`
    fs.writeFileSync(tmp, html.replace('/*FONTS*/', biz(400, 'BIZUDPGothic-Regular.ttf') + biz(700, 'BIZUDPGothic-Bold.ttf')).replaceAll('url(/fonts/', `url(${pub}/fonts/`))
    // virtual-time-budget：Webフォントを読み終えるまで待ってから撮る
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1200,630', '--virtual-time-budget=10000', `--screenshot=${out}`, pathToFileURL(tmp).href], { stdio: 'ignore' })
    fs.rmSync(tmp)
    if (!fs.existsSync(out)) throw new Error(`OGP画像を作れませんでした: ${file}（CHROME=${CHROME}）`)
  }
  return `/og/${file}`
}
