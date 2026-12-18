// 和文の書体（BIZ UDPゴシック）を、サイトで使う文字だけに絞って自分で配る
//   prepare（開発とOGP用）：データとテンプレートの文字で public/fonts/biz-400.woff2・biz-700.woff2 を作る（多めに入る）
//   ビルドの後（node scripts/fonts.mjs）：dist に出た文字だけで作り直し、名前に中身のハッシュを入れて HTML の参照を書き換える
//   （文字が増えればURLも変わり、古い控えに引きずられない）
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import subsetFont from 'subset-font'

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const WEIGHTS = { 400: 'BIZUDPGothic-Regular.ttf', 700: 'BIZUDPGothic-Bold.ttf' }
let ASCII = ''
for (let c = 0x20; c < 0x7f; c++) ASCII += String.fromCharCode(c) // いつも入れる（記号と、欧文の書体が届く前の代わり）

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const uniq = (s) => [...new Set([...ASCII, ...s])].filter((c) => c >= ' ').join('')
const subset = (w, text) => subsetFont(fs.readFileSync(path.join(repo, 'scripts/fonts/biz', WEIGHTS[w])), text, { targetFormat: 'woff2' })

export const bizFaces = (fonts) =>
  Object.entries(fonts).map(([w, u]) => `@font-face{font-family:'BIZ UDPGothic';font-weight:${w};font-display:swap;src:url(${u}) format('woff2')}`).join('')
export const DEV_FONTS = { 400: '/fonts/biz-400.woff2', 700: '/fonts/biz-700.woff2' }

export async function devFonts(data, publicDir) {
  const src = walk(path.join(repo, 'src')).filter((f) => /\.(astro|js)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8'))
  const text = uniq(JSON.stringify(data) + src.join(''))
  for (const [w, u] of Object.entries(DEV_FONTS)) fs.writeFileSync(path.join(publicDir, u), await subset(w, text))
}

// 欧文の書体（Source Sans）が受け持つ範囲。global.css の unicode-range から読む。ここは和文の書体に入れない
const LATIN = fs.readFileSync(path.join(repo, 'src/styles/global.css'), 'utf8').match(/Source Sans 3 adj[^}]*unicode-range:([^;}]+)/)[1].split(',').map((r) => r.trim().slice(2).split('-').map((h) => parseInt(h, 16)))
const latin = (c) => LATIN.some(([a, b = a]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b)

export async function finalizeFonts(dist) {
  const files = walk(dist)
  const pages = files.filter((f) => f.endsWith('.html'))
  // 見える文字だけ：HTMLのコメントと style は除く。JS（コピーしたときの文言など）とテキストの出力は入れる
  const text = [...new Set(
    files
      .filter((f) => /\.(html|js|txt|xml)$/.test(f))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<style[\s\S]*?<\/style>/g, ''),
  )].filter((c) => c >= ' ' && !latin(c)).join('')
  const map = {}
  for (const [w, u] of Object.entries(DEV_FONTS)) {
    const buf = await subset(w, text)
    const name = `/fonts/biz-${w}-${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8)}.woff2`
    fs.writeFileSync(path.join(dist, name), buf)
    fs.rmSync(path.join(dist, u))
    map[u] = name
  }
  for (const f of pages) {
    let html = fs.readFileSync(f, 'utf8')
    for (const [from, to] of Object.entries(map)) html = html.replaceAll(from, to)
    fs.writeFileSync(f, html)
  }
  return { chars: text.length, files: Object.values(map).map((n) => `${n} ${fs.statSync(path.join(dist, n)).size}B`) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await finalizeFonts(path.join(repo, 'dist'))
  console.log(`fonts: ${r.chars}字 → ${r.files.join('、')}`)
}
