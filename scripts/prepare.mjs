// 公開用リポジトリ（content/ と activity/）を読み、サイトが使う形に直して src/data/site.json に書く。
// 画像はここで縮小して public/img/ に置き、読み込み中に敷く小さな画像（24px幅）を埋め込み用に作る。
// 決まりに合わない内容（使えないMarkdown、知らない状態など）があれば止める。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { siteOgp, projectOgp, renderOgp } from './ogp.mjs'
import { devFonts } from './fonts.mjs'
import { marked } from 'marked'
import YAML from 'yaml'
import sharp from 'sharp'

export const STATUSES = ['進行中', '一区切り', '休止']
const WIDTHS = [680, 1360]

export class ContentError extends Error {}
const fail = (file, msg) => {
  throw new ContentError(`${file}: ${msg}`)
}

// URLの照合に使うキー。ホストは小文字、末尾の / と # 以降は落とす
export function normalizeUrl(u) {
  const x = new URL(u)
  x.hash = ''
  x.hostname = x.hostname.toLowerCase()
  return x.href.replace(/\/$/, '')
}

const SERVICES = { 'github.com': 'GitHub', 'zenn.dev': 'Zenn', 'note.com': 'note', 'makerworld.com': 'MakerWorld', 'x.com': 'X', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube' }
// サービスの置き場所。知らないホストは自分のWebサービスとして「Web」
const STORES = { 'chromewebstore.google.com': 'Chromeウェブストア', 'apps.apple.com': 'App Store', 'play.google.com': 'Google Play' }
export const storeOf = (u) => STORES[new URL(u).hostname] ?? 'Web'

export const serviceOf = (u) => {
  const h = new URL(u).hostname.replace(/^www\./, '')
  return SERVICES[h] ?? h
}

// 2026-12-05 → 2026.12.5
export const formatDate = (d) => {
  if (!d) return ''
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number)
  return day ? `${y}.${m}.${day}` : `${y}.${m}`
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// ---- Markdown（CommonMark の部分集合） ----
// 段落（行末の \ で強制改行）・見出し（## だけ）・リスト（- と 1.、入れ子なし）・文中リンク・インラインコード・コードブロック・画像（1行1枚、[ ] がキャプション）
const INLINE_OK = new Set(['text', 'escape', 'link', 'codespan', 'br'])
function checkInline(tokens, file) {
  for (const t of tokens ?? []) {
    if (!INLINE_OK.has(t.type)) fail(file, `本文に使えない書き方があります（${t.type}）: ${t.raw.trim()}`)
    if (t.type === 'text' && t.tokens) checkInline(t.tokens, file)
    if (t.type === 'link') checkInline(t.tokens, file)
  }
}

export function parseBody(md, file) {
  const blocks = []
  for (const t of marked.lexer(md)) {
    if (t.type === 'space') continue
    if (t.type === 'paragraph') {
      const inl = t.tokens.filter((x) => !(x.type === 'text' && !x.text.trim()))
      if (inl.some((x) => x.type === 'image')) {
        if (inl.length !== 1) fail(file, `画像は1行に1枚だけ置けます: ${t.raw.trim()}`)
        blocks.push({ type: 'image', src: inl[0].href, caption: inl[0].text })
      } else {
        checkInline(t.tokens, file)
        blocks.push({ type: 'p', html: marked.parser([t]) })
      }
    } else if (t.type === 'heading') {
      if (t.depth !== 2) fail(file, `見出しは ## だけ使えます: ${t.raw.trim()}`)
      checkInline(t.tokens, file)
      blocks.push({ type: 'h2', html: marked.parser([t]) })
    } else if (t.type === 'list') {
      for (const it of t.items) {
        if (it.task) fail(file, `チェックボックスは使えません: ${it.raw.trim()}`)
        for (const c of it.tokens) {
          if (c.type === 'list') fail(file, `リストは入れ子にできません: ${it.raw.trim()}`)
          if (c.type !== 'text' && c.type !== 'space') fail(file, `リストの中に使えない書き方があります（${c.type}）`)
          checkInline(c.tokens, file)
        }
      }
      blocks.push({ type: 'list', html: marked.parser([t]) })
    } else if (t.type === 'code') {
      if (t.codeBlockStyle === 'indented') fail(file, 'コードブロックは ``` で囲んでください')
      blocks.push({ type: 'code', html: `<pre><code>${esc(t.text)}</code></pre>` })
    } else {
      fail(file, `本文に使えない書き方があります（${t.type}）: ${t.raw.trim().slice(0, 60)}`)
    }
  }
  return blocks
}

// ---- 画像 ----
async function prepareImage(srcFile, outDir, publicBase) {
  const st = fs.statSync(srcFile)
  if (st.size > 24 * 1024 * 1024) fail(srcFile, '25MiBに近い画像は置けません')
  const name = path.basename(srcFile).replace(/\.[^.]+$/, '')
  const img = sharp(srcFile).rotate()
  const { width, height } = await img.metadata()
  fs.mkdirSync(outDir, { recursive: true })
  const srcset = []
  for (const w of WIDTHS.filter((w) => w < width).concat(Math.min(width, WIDTHS.at(-1)))) {
    const file = `${name}-${w}.webp`
    const out = path.join(outDir, file)
    if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < st.mtimeMs) {
      await sharp(srcFile).rotate().resize({ width: w }).webp({ quality: 82 }).toFile(out)
    }
    srcset.push(`${publicBase}/${file} ${w}w`)
  }
  const lqip = await sharp(srcFile).rotate().resize({ width: 24 }).webp({ quality: 50 }).toBuffer()
  const last = srcset.at(-1).split(' ')[0]
  return { src: last, srcset: srcset.join(', '), width, height, lqip: `data:image/webp;base64,${lqip.toString('base64')}` }
}

// ---- 日付の一番新しいもの（YYYY-MM-DD）。なければ undefined ----
const latest = (ds) => ds.filter(Boolean).map((d) => String(d).slice(0, 10)).sort().at(-1)

// content の最後のコミットの日付
// content のリポジトリ（root/.git）があるときだけ。サンプルではコミットの日付を使わない
function lastCommitDate(root, file) {
  if (!fs.existsSync(path.join(root, '.git'))) return null
  try {
    return execFileSync('git', ['-C', root, 'log', '-1', '--format=%aI', '--', path.relative(root, file)], { encoding: 'utf8' }).trim().slice(0, 10) || null
  } catch {
    return null
  }
}

const KINDS = [
  ['articles', '記事'],
  ['videos', '動画'],
  ['repositories', 'リポジトリ'],
  ['models', '3Dモデル'],
  ['links', '関連リンク'],
]

function resolveLinks(fm, links, file) {
  return KINDS.map(([key, label]) => {
    const items = (fm[key] ?? []).map((it) => {
      const own = typeof it === 'string' ? { url: it } : it
      if (!own?.url) fail(file, `${key} の項目に url がありません`)
      const got = links[normalizeUrl(own.url)] ?? {}
      const title = own.title ?? got.title
      if (!title) fail(file, `${own.url} の題が取れていません（activity/links.json にも手書きの title にもない）`)
      return {
        url: own.url,
        title,
        service: own.service ?? got.service ?? serviceOf(own.url),
        published: own.published ?? got.published ?? null,
        updated: got.updated ?? null,
      }
    })
    return { key, label, items }
  }).filter((g) => g.items.length)
}

export async function prepare(root, outFile, publicDir) {
  const projDir = path.join(root, 'content/projects')
  const linksFile = path.join(root, 'activity/links.json')
  const links = fs.existsSync(linksFile) ? JSON.parse(fs.readFileSync(linksFile, 'utf8')) : {}
  // 非公開のリポジトリの更新日（slug → 日付）。export-notion.mjs の exportHidden が書く
  const hiddenFile = path.join(root, 'activity/updated.json')
  const hidden = fs.existsSync(hiddenFile) ? JSON.parse(fs.readFileSync(hiddenFile, 'utf8')) : {}
  const activitiesFile = path.join(root, 'content/activities.json')
  const activities = fs.existsSync(activitiesFile) ? JSON.parse(fs.readFileSync(activitiesFile, 'utf8')) : []

  const projects = []
  for (const f of fs.readdirSync(projDir).filter((f) => f.endsWith('.md')).sort()) {
    const file = path.join(projDir, f)
    const slug = f.slice(0, -3)
    if (!/^[a-z0-9-]+$/.test(slug)) fail(file, 'slug は a-z・0-9・- だけ使えます')
    const m = fs.readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
    if (!m) fail(file, 'frontmatter がありません')
    const fm = YAML.parse(m[1], { schema: 'core' }) ?? {}
    for (const k of ['title', 'summary', 'status', 'started']) if (!fm[k]) fail(file, `${k} がありません`)
    if (!STATUSES.includes(fm.status)) fail(file, `状態は ${STATUSES.join('・')} のどれかです: ${fm.status}`)
    const tags = fm.tags ?? []
    const started = String(fm.started)
    const groups = resolveLinks(fm, links, file)
    const services = (fm.services ?? []).map((it) => {
      const own = typeof it === 'string' ? { url: it } : it
      if (!own?.url) fail(file, 'services の項目に url がありません')
      // 出すのは題（Notionの「タイトル」で上書きできる）。題が取れなければ置き場所の名前
      const got = links[normalizeUrl(own.url)] ?? {}
      return { url: own.url, title: own.title ?? got.title ?? own.service ?? storeOf(own.url), service: own.service ?? storeOf(own.url) }
    })

    const body = parseBody(m[2], file)
    for (const b of body.filter((b) => b.type === 'image')) {
      const src = path.resolve(projDir, b.src)
      if (!src.startsWith(path.join(projDir, slug) + path.sep) || !fs.existsSync(src)) fail(file, `画像は ${slug}/ の中に置いてください: ${b.src}`)
      Object.assign(b, await prepareImage(src, path.join(publicDir, 'img', slug), `/img/${slug}`))
    }

    // 更新日（並べ替え・表示）はプロジェクトそのものの日付：リポジトリ（非公開のものも）の更新・記事と動画の公開日と開始日のうち一番新しいもの
    // 変更日（sitemapのlastmod）は、それとこのページのコミット（Notionでの編集）の新しい方
    const updated = latest([started, hidden[slug], ...groups.flatMap((g) => g.items.map((i) => (['articles', 'videos'].includes(g.key) ? i.published : g.key === 'repositories' ? i.updated : null)))])
    const modified = latest([updated, lastCommitDate(root, file)])

    projects.push({ slug, title: fm.title, summary: fm.summary, pinned: !!fm.pinned, status: fm.status, tags, started, startedLabel: formatDate(started), updated, updatedLabel: formatDate(updated), modified, services, groups, body })
  }
  projects.sort((a, b) => b.updated.localeCompare(a.updated) || a.slug.localeCompare(b.slug))

  // タグは件数の多い順、同じ数なら名前順
  const count = new Map()
  for (const p of projects) for (const t of p.tags) count.set(t, (count.get(t) ?? 0) + 1)
  const tags = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([t]) => t)

  // 和文の書体を、使う文字だけに絞る（開発用。配るものはビルドの後に絞り直す）
  await devFonts({ projects, activities }, publicDir)

  // OGP画像。いまの中身に当たらない古い画像は消す
  const ogDir = path.join(publicDir, 'og')
  const ogp = renderOgp(siteOgp(), ogDir, 'site')
  for (const p of projects) p.ogp = renderOgp(projectOgp(p), ogDir, p.slug)
  const keep = new Set([ogp, ...projects.map((p) => p.ogp)].map((u) => path.basename(u)))
  for (const f of fs.readdirSync(ogDir)) if (!keep.has(f)) fs.rmSync(path.join(ogDir, f))

  // 活動の年月は 2025.06。等幅で桁をそろえるので0埋めのまま
  // 公開用リポジトリの最新のコミットの日付（content と activity のどちらの publish でも進む）。コミットは日本時間で積むので、先頭10文字が日本の日付。サンプルにはない
  const lastCommit = fs.existsSync(path.join(root, '.git')) ? execFileSync('git', ['-C', root, 'log', '-1', '--format=%cI'], { encoding: 'utf8' }).trim().slice(0, 10) || null : null
  const data = { ogp, lastCommit, projects, tags, statuses: STATUSES, activities: activities.map((a) => ({ ...a, dateLabel: String(a.date).slice(0, 7).replace('-', '.') })) }
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify(data, null, 2))
  return data
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const repo = path.resolve(here, '..')
  const root = path.resolve(repo, process.env.CONTENT_ROOT ?? 'sample')
  try {
    const d = await prepare(root, path.join(repo, 'src/data/site.json'), path.join(repo, 'public'))
    console.log(`prepare: ${d.projects.length} projects from ${root}`)
  } catch (e) {
    if (e instanceof ContentError) {
      console.error(`内容の決まりに合いません\n  ${e.message}`)
      process.exit(1)
    }
    throw e
  }
}
